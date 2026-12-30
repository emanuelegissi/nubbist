import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, expect, onTestFinished, test, vi } from 'vitest'
import { createFirstOwner } from '../src/credentials.js'
import { migrateHome, migrations, openHome } from '../src/home.js'
import { createServer } from '../src/server.js'
import { openDatabase } from '../src/sqlite.js'

const headers = { host: 'example.test', origin: 'https://example.test' }
const payload = { username: 'alice', password: 'synthetic passphrase' }
const login = { method: 'POST', url: '/api/auth/login', headers, payload } as const
const me = '/api/auth/me'
const logout = '/api/auth/logout'
const failure = { error: 'authentication_failed' }
let template: string
let id: string

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nubbist-auth-'))
  template = join(dir, 'v2.sqlite')
  const db = openDatabase(template)
  try {
    migrateHome(db, migrations.slice(0, 2))
    id = await createFirstOwner(db, payload.username, payload.password)
  } finally {
    db.close()
  }
  return () => rmSync(dir, { recursive: true })
})

function fixture(loopbackHttp = false) {
  const dir = mkdtempSync(join(tmpdir(), 'nubbist-'))
  const home = join(dir, 'home.sqlite')
  copyFileSync(template, home)
  const start = () => createServer(undefined, undefined, undefined, { home, loopbackHttp })
  const app = start()
  const db = openHome(home)
  onTestFinished(async () => {
    await app.close()
    db.close()
    rmSync(dir, { recursive: true })
  })
  return { app, db, start }
}

test('v2 upgrades, issues only an opaque cookie and resolves identity after restart', async () => {
  const { app, db, start } = fixture()
  expect(db.get('PRAGMA user_version')?.user_version).toBe(BigInt(migrations.length))
  const response = await app.inject(login)
  expect(response.statusCode).toBe(200)
  expect(response.json()).toEqual({
    id,
    username: 'alice',
    language: null,
    locale: null,
    isOwner: true,
  })
  expect(response.headers['cache-control']).toBe('no-store')
  const cookie = response.cookies[0]
  expect(cookie).toMatchObject({
    name: '__Host-nubbist',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: 28800,
  })
  expect(cookie.domain).toBeUndefined()
  expect(cookie.value).toMatch(/^[a-zA-Z0-9_-]{43}$/)
  const stored = db.get('SELECT * FROM sessions')
  expect(Object.keys(stored ?? {}).sort()).toEqual(['expires_at', 'token_digest', 'user_id'])
  expect(stored?.token_digest).toEqual(
    new Uint8Array(createHash('sha256').update(cookie.value).digest()),
  )
  expect(
    db.get(
      'SELECT 1 FROM sessions WHERE token_digest = ? OR token_digest = ?',
      cookie.value,
      Buffer.from(cookie.value, 'base64url'),
    ),
  ).toBeUndefined()
  await app.close()
  const restarted = start()
  try {
    const identity = await restarted.inject({
      url: me,
      headers: { cookie: `other=x; ${cookie.name}=${cookie.value}` },
    })
    expect(identity.json()).toEqual({
      id,
      username: 'alice',
      language: null,
      locale: null,
      isOwner: true,
    })
    expect(identity.headers['cache-control']).toBe('no-store')
  } finally {
    await restarted.close()
  }
})

test('unknown, wrong and inactive accounts fail identically and deactivation revokes sessions', async () => {
  const { app, db } = fixture()
  db.exec(
    "INSERT INTO users (id, username) VALUES ('b', 'bob'); INSERT INTO memberships VALUES ('owner', 'b')",
  )
  const response = await app.inject(login)
  const cookie = response.headers['set-cookie']?.toString().split(';')[0]
  expect(db.all('SELECT user_id FROM sessions')).toHaveLength(1)
  db.run('UPDATE users SET active = 0 WHERE id = ?', id)
  expect(db.all('SELECT user_id FROM sessions')).toHaveLength(0)
  for (const bad of [
    payload,
    { ...payload, username: 'missing' },
    { ...payload, username: 'bob' },
  ]) {
    const result = await app.inject({ ...login, payload: bad })
    expect(result.statusCode).toBe(401)
    expect(result.json()).toEqual(failure)
    expect(result.headers['set-cookie']).toBeUndefined()
  }
  db.run('UPDATE users SET active = 1 WHERE id = ?', id)
  expect((await app.inject({ url: me, headers: { cookie } })).statusCode).toBe(401)
  const wrong = await app.inject({ ...login, payload: { ...payload, password: 'wrong' } })
  expect(wrong.statusCode).toBe(401)
  expect(wrong.json()).toEqual(failure)
})

test('missing, malformed, unknown, rotated, expired and reset sessions are rejected', async () => {
  const { app, db } = fixture()
  const status = async (cookie?: string) =>
    (await app.inject({ url: me, headers: cookie ? { cookie } : {} })).statusCode
  expect(await status()).toBe(401)
  expect(await status('__Host-nubbist=bad')).toBe(401)
  expect(await status(`__Host-nubbist=${'a'.repeat(43)}`)).toBe(401)
  const issue = async (cookie?: string) => {
    const response = await app.inject({
      ...login,
      headers: cookie ? { ...headers, cookie } : headers,
    })
    expect(response.statusCode).toBe(200)
    return response.headers['set-cookie']?.toString().split(';')[0]
  }
  const first = await issue()
  const second = await issue(first)
  expect(await status(first)).toBe(401)
  expect(await status(second)).toBe(200)
  db.exec('UPDATE sessions SET expires_at = 0')
  expect(await status(second)).toBe(401)
  const third = await issue()
  expect(db.all('SELECT user_id FROM sessions')).toHaveLength(1)
  db.exec('UPDATE local_credentials SET salt = randomblob(16)')
  expect(await status(third)).toBe(401)
})

test('login and logout require a matching HTTPS Origin, logout revokes the cookie', async () => {
  const { app, db } = fixture()
  const cookie = (await app.inject(login)).headers['set-cookie']?.toString().split(';')[0]
  for (const origin of [undefined, 'null', 'https://other.test', 'http://example.test']) {
    const forged = { host: headers.host, cookie, ...(origin ? { origin } : {}) }
    expect((await app.inject({ ...login, headers: forged })).statusCode).toBe(403)
    expect((await app.inject({ method: 'POST', url: logout, headers: forged })).statusCode).toBe(
      403,
    )
  }
  expect((await app.inject({ url: me, headers: { cookie } })).statusCode).toBe(200)
  const result = await app.inject({ method: 'POST', url: logout, headers: { ...headers, cookie } })
  expect(result.statusCode).toBe(204)
  expect(result.cookies[0]).toMatchObject({
    maxAge: 0,
    secure: true,
    httpOnly: true,
    sameSite: 'Strict',
  })
  expect(db.all('SELECT user_id FROM sessions')).toHaveLength(0)
  expect((await app.inject({ url: me, headers: { cookie } })).statusCode).toBe(401)
})

test('HTTP cookies require explicit development mode and a loopback host and peer', async () => {
  const local = { host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173' }
  const { app } = fixture(true)
  expect(
    (await app.inject({ ...login, headers: local, remoteAddress: '192.0.2.1' })).statusCode,
  ).toBe(403)
  expect(
    (await app.inject({ ...login, headers: { ...headers, origin: 'http://example.test' } }))
      .statusCode,
  ).toBe(403)
  const response = await app.inject({ ...login, headers: local })
  expect(response.statusCode).toBe(200)
  expect(response.cookies[0]).toMatchObject({
    name: 'nubbist_dev',
    httpOnly: true,
    sameSite: 'Strict',
  })
  expect(response.cookies[0].secure).toBeUndefined()
})

test('login attempts are limited by peer before scrypt and recover after the window', async () => {
  const { app } = fixture()
  const now = vi.spyOn(Date, 'now')
  try {
    for (let i = 0; i < 5; i++) {
      const response = await app.inject({
        ...login,
        headers: { ...headers, 'x-forwarded-for': `192.0.2.${i}` },
        payload: {},
      })
      expect(response.statusCode).toBe(401)
    }
    const limited = await app.inject(login)
    expect(limited.statusCode).toBe(429)
    expect(limited.headers['retry-after']).toBeDefined()
    now.mockReturnValue(Date.now() + 61000)
    expect((await app.inject(login)).statusCode).toBe(200)
  } finally {
    now.mockRestore()
  }
})

test('authentication errors do not echo malformed JSON', async () => {
  const { app } = fixture()
  const result = await app.inject({
    ...login,
    headers: { ...headers, 'content-type': 'application/json' },
    payload: '{"password": synthetic-secret}',
  })
  expect(result.statusCode).toBe(400)
  expect(result.json()).toEqual(failure)
})

test('preferences survive logout and restart, remain per-user and reset independently', async () => {
  const { app, db, start } = fixture()
  db.exec(`
    UPDATE instance_settings SET language='it', locale='en-US';
    INSERT INTO users (id, username) VALUES ('b','bob');
    INSERT INTO local_credentials SELECT 'b',algorithm,version,n,r,p,salt,derived_key FROM local_credentials;
  `)
  expect((await app.inject('/api/auth/defaults')).json()).toEqual({
    language: 'it',
    locale: 'en-US',
  })
  const alice = (await app.inject(login)).cookies[0]
  const bob = (await app.inject({ ...login, payload: { ...payload, username: 'bob' } })).cookies[0]
  const aliceHeaders = { ...headers, cookie: `${alice.name}=${alice.value}` }
  const bobHeaders = { ...headers, cookie: `${bob.name}=${bob.value}` }
  const url = '/api/auth/preferences'
  const save = { method: 'POST', url, headers: aliceHeaders } as const
  expect(
    (await app.inject({ ...save, payload: { language: 'en', locale: 'it-IT' } })).json(),
  ).toEqual({
    id,
    username: 'alice',
    isOwner: true,
    language: 'en',
    locale: 'it-IT',
  })
  expect((await app.inject({ url: me, headers: bobHeaders })).json()).toEqual({
    id: 'b',
    username: 'bob',
    isOwner: false,
    language: null,
    locale: null,
  })
  const stale = await app.inject({
    ...save,
    headers: { ...bobHeaders, 'x-nubbist-user': id },
    payload: { language: 'en' },
  })
  expect(stale.statusCode).toBe(409)
  expect(
    (await app.inject({ ...save, headers: bobHeaders, payload: { locale: 'en-US' } })).json(),
  ).toMatchObject({ language: null, locale: 'en-US' })
  await app.inject({ method: 'POST', url: logout, headers: aliceHeaders })
  expect((await app.inject({ ...save, payload: { language: null } })).statusCode).toBe(401)
  await app.close()
  const restarted = start()
  try {
    const response = await restarted.inject(login)
    expect(response.json()).toMatchObject({ language: 'en', locale: 'it-IT' })
    const cookie = response.cookies[0]
    const current = { ...save, headers: { ...headers, cookie: `${cookie.name}=${cookie.value}` } }
    expect(
      (await restarted.inject({ ...current, payload: { language: null } })).json(),
    ).toMatchObject({ language: null, locale: 'it-IT' })
    expect(
      (await restarted.inject({ ...current, payload: { locale: null } })).json(),
    ).toMatchObject({ language: null, locale: null })
  } finally {
    await restarted.close()
  }
})

test('preference changes require a session, same origin and only supported fields', async () => {
  const { app, db } = fixture()
  const save = {
    method: 'POST',
    url: '/api/auth/preferences',
    headers,
    payload: { locale: 'it-IT' },
  } as const
  expect((await app.inject(save)).statusCode).toBe(401)
  const session = (await app.inject(login)).cookies[0]
  const cookie = `${session.name}=${session.value}`
  for (const forged of [
    { cookie, host: headers.host },
    { ...headers, cookie, origin: 'https://elsewhere.test' },
  ]) {
    expect((await app.inject({ ...save, headers: forged })).statusCode).toBe(403)
  }
  for (const invalid of [
    {},
    { language: 'it-IT' },
    { language: 'fr' },
    { language: 'en', locale: 'fr-FR' },
    { locale: 1 },
    { language: null, id: 'b' },
    { username: 'alice', locale: 'it-IT' },
  ]) {
    expect(
      (await app.inject({ ...save, headers: { ...headers, cookie }, payload: invalid })).statusCode,
    ).toBe(400)
  }
  expect(db.get('SELECT language, locale FROM users')).toEqual({ language: null, locale: null })
})
