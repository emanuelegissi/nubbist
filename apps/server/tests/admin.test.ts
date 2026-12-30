import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, expect, onTestFinished, test, vi } from 'vitest'
import * as credentials from '../src/credentials.js'
import { migrateHome, migrations, openHome } from '../src/home.js'
import { createServer } from '../src/server.js'
import { login } from '../src/sessions.js'
import { openDatabase } from '../src/sqlite.js'

const headers = { host: 'example.test', origin: 'https://example.test' }
const password = 'synthetic account password'
let template: string
let ownerId: string
let ownerCookie: string
let bobCookie: string

// Exercise the upgrade with existing users and live sessions.
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nubbist-v3-'))
  template = join(dir, 'home.sqlite')
  const db = openDatabase(template)
  try {
    migrateHome(db, migrations.slice(0, 3))
    ownerId = await credentials.createFirstOwner(db, 'alice', password)
    db.run("INSERT INTO users (id,username) VALUES ('b','bob')")
    credentials.storeCredential(db, 'b', await credentials.hashPassword(password))
    const alice = await login(db, 'alice', password)
    const bob = await login(db, 'bob', password)
    if (!alice || !bob) throw new Error('Fixture login failed')
    ownerCookie = `__Host-nubbist=${alice.token}`
    bobCookie = `__Host-nubbist=${bob.token}`
  } finally {
    db.close()
  }
  return () => rmSync(dir, { recursive: true })
})

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'nubbist-admin-'))
  const home = join(dir, 'home.sqlite')
  copyFileSync(template, home)
  const app = createServer(undefined, undefined, undefined, { home })
  const db = openHome(home)
  onTestFinished(async () => {
    await app.close()
    db.close()
    rmSync(dir, { recursive: true })
  })
  function admin(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT',
    path: string,
    payload?: Record<string, unknown>,
    cookie = ownerCookie,
  ) {
    return app.inject({
      method,
      url: `/api/admin/${path}`,
      headers: { ...headers, cookie },
      payload,
    })
  }
  function signIn(username: string, secret = password) {
    return app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers,
      payload: { username, password: secret },
    })
  }
  const me = (cookie: string) => app.inject({ url: '/api/auth/me', headers: { cookie } })
  const audit = () =>
    db.all('SELECT actor_id, action, target_id, member_id, created_at FROM admin_audit ORDER BY id')
  return { app, db, admin, signIn, me, audit }
}

test('every admin route requires an active owner and every write requires the same origin', async () => {
  const { admin, app, audit, db } = fixture()
  expect(db.get('PRAGMA user_version')?.user_version).toBe(BigInt(migrations.length))
  for (const [method, path] of [
    ['GET', 'users'],
    ['POST', 'users'],
    ['PATCH', 'users/b'],
    ['POST', 'users/b/password'],
    ['DELETE', 'users/b/sessions'],
    ['GET', 'groups'],
    ['POST', 'groups'],
    ['PATCH', 'groups/owner'],
    ['DELETE', 'groups/owner'],
    ['PUT', 'groups/owner/members/b'],
    ['DELETE', 'groups/owner/members/b'],
  ] as const) {
    const anonymous = await admin(method, path, undefined, '')
    expect(anonymous.statusCode).toBe(401)
    const denied = await admin(method, path, undefined, bobCookie)
    expect(denied.statusCode).toBe(403)
    expect(denied.json()).toEqual({ error: 'owner_required' })
    if (method === 'GET') continue
    for (const forged of [{ host: headers.host }, { ...headers, origin: 'https://other.test' }]) {
      const result = await app.inject({
        method,
        url: `/api/admin/${path}`,
        headers: { ...forged, cookie: ownerCookie },
      })
      expect(result.statusCode).toBe(403)
      expect(result.json()).toEqual({ error: 'forbidden' })
    }
  }
  const users = await admin('GET', 'users')
  expect(users.headers['cache-control']).toBe('no-store')
  expect(users.json()).toEqual([
    { id: ownerId, username: 'alice', active: true },
    { id: 'b', username: 'bob', active: true },
  ])
  db.exec('UPDATE sessions SET expires_at = 0')
  expect((await admin('GET', 'users')).statusCode).toBe(401)
  expect(audit()).toEqual([])
})

test('create and rename retain the same user ID, credentials and session', async () => {
  const { admin, signIn, me, audit } = fixture()
  const created = await admin('POST', 'users', { username: '  carol ', password })
  expect(created.statusCode).toBe(201)
  const { id } = created.json()
  expect(created.json()).toEqual({ id: expect.any(String), username: 'carol', active: true })
  const response = await signIn('carol')
  expect(response.json()).toMatchObject({ id, username: 'carol' })
  const cookie = response.headers['set-cookie']?.toString().split(';')[0] ?? ''
  expect((await admin('POST', 'users', { username: 'carol', password })).json()).toEqual({
    error: 'username_taken',
  })
  expect((await admin('PATCH', `users/${id}`, { username: 'bob' })).json()).toEqual({
    error: 'username_taken',
  })
  expect((await admin('PATCH', `users/${id}`, { username: 'chris' })).statusCode).toBe(204)
  expect((await me(cookie)).json()).toMatchObject({ id, username: 'chris' })
  expect((await signIn('chris')).statusCode).toBe(200)
  expect(audit()).toEqual(
    ['user.create', 'user.rename'].map((action) => ({
      actor_id: ownerId,
      action,
      target_id: id,
      member_id: null,
      created_at: expect.any(BigInt),
    })),
  )
})

test('groups keep stable IDs and must be empty before deletion', async () => {
  const { admin, audit } = fixture()
  const created = await admin('POST', 'groups', { name: 'Team' })
  expect(created.statusCode).toBe(201)
  const { id } = created.json()
  expect((await admin('POST', 'groups', { name: 'Team' })).json()).toEqual({
    error: 'group_name_taken',
  })
  expect((await admin('PATCH', `groups/${id}`, { name: 'owner' })).json()).toEqual({
    error: 'group_name_taken',
  })
  const member = `groups/${id}/members/b`
  expect((await admin('PUT', member)).statusCode).toBe(204)
  expect((await admin('PUT', member)).statusCode).toBe(204)
  expect((await admin('PATCH', `groups/${id}`, { name: 'Staff' })).statusCode).toBe(204)
  const groups = (await admin('GET', 'groups')).json()
  expect(groups.groups).toEqual([
    { id, name: 'Staff' },
    { id: 'owner', name: 'owner' },
  ])
  expect(groups.memberships).toContainEqual({ groupId: id, userId: 'b' })
  expect((await admin('DELETE', `groups/${id}`)).json()).toEqual({ error: 'group_not_empty' })
  expect((await admin('DELETE', member)).statusCode).toBe(204)
  expect((await admin('DELETE', `groups/${id}`)).statusCode).toBe(204)
  expect((await admin('DELETE', `groups/${id}`)).statusCode).toBe(404)
  expect(audit().map((row) => [row.action, row.target_id, row.member_id])).toEqual([
    ['group.create', id, null],
    ['membership.add', id, 'b'],
    ['group.rename', id, null],
    ['membership.remove', id, 'b'],
    ['group.delete', id, null],
  ])
})

test('a stale administration tab cannot write as a different owner', async () => {
  const { app, audit } = fixture()
  const response = await app.inject({
    method: 'POST',
    url: '/api/admin/groups',
    headers: { ...headers, cookie: ownerCookie, 'x-nubbist-user': 'b' },
    payload: { name: 'staff' },
  })
  expect(response.statusCode).toBe(409)
  expect(response.json()).toEqual({ error: 'account_changed' })
  expect(audit()).toEqual([])
})

test('existing sessions gain and lose owner access immediately, including self-removal', async () => {
  const { admin, me, audit } = fixture()
  const path = 'groups/owner/members/b'
  expect((await me(bobCookie)).json().isOwner).toBe(false)
  expect((await admin('PUT', path)).statusCode).toBe(204)
  expect((await me(bobCookie)).json().isOwner).toBe(true)
  expect((await admin('GET', 'users', undefined, bobCookie)).statusCode).toBe(200)
  expect((await admin('DELETE', path, undefined, bobCookie)).statusCode).toBe(204)
  expect((await admin('GET', 'users', undefined, bobCookie)).statusCode).toBe(403)
  expect((await me(bobCookie)).json().isOwner).toBe(false)
  expect(audit().map((row) => row.actor_id)).toEqual([ownerId, 'b'])
})

test('the protected group and last active owner survive rejected changes', async () => {
  const { admin, audit } = fixture()
  await admin('PUT', 'groups/owner/members/b')
  await admin('PATCH', 'users/b', { active: false })
  expect((await admin('PATCH', 'groups/owner', { name: 'other' })).json()).toEqual({
    error: 'protected_group',
  })
  expect((await admin('DELETE', 'groups/owner')).json()).toEqual({ error: 'protected_group' })
  expect((await admin('DELETE', `groups/owner/members/${ownerId}`)).json()).toEqual({
    error: 'last_active_owner',
  })
  expect((await admin('PATCH', `users/${ownerId}`, { active: false })).json()).toEqual({
    error: 'last_active_owner',
  })
  expect((await admin('GET', 'groups')).statusCode).toBe(200)
  expect(audit()).toHaveLength(2)
})

test('reset and explicit revocation invalidate all target sessions only', async () => {
  const { admin, signIn, me, audit } = fixture()
  const second = await signIn('bob')
  const cookie = second.headers['set-cookie']?.toString().split(';')[0] ?? ''
  expect((await me(cookie)).statusCode).toBe(200)
  const changed = 'new synthetic password'
  expect((await admin('POST', 'users/b/password', { password: changed })).statusCode).toBe(204)
  expect((await me(cookie)).statusCode).toBe(401)
  expect((await me(bobCookie)).statusCode).toBe(401)
  expect((await signIn('bob')).statusCode).toBe(401)
  const current = await signIn('bob', changed)
  expect(current.statusCode).toBe(200)
  expect((await admin('DELETE', 'users/b/sessions')).statusCode).toBe(204)
  expect((await me(current.headers['set-cookie']?.toString().split(';')[0] ?? '')).statusCode).toBe(
    401,
  )
  expect((await me(ownerCookie)).statusCode).toBe(200)
  expect(audit().map((row) => row.action)).toEqual(['user.reset_password', 'user.revoke_sessions'])
})

test('deactivation blocks login and reactivation never restores revoked sessions', async () => {
  const { admin, me, signIn, audit } = fixture()
  expect((await admin('PATCH', 'users/b', { active: false })).statusCode).toBe(204)
  expect((await me(bobCookie)).statusCode).toBe(401)
  expect((await signIn('bob')).statusCode).toBe(401)
  expect((await admin('PATCH', 'users/b', { active: true })).statusCode).toBe(204)
  expect((await me(bobCookie)).statusCode).toBe(401)
  expect((await signIn('bob')).statusCode).toBe(200)
  expect(audit().map((row) => row.action)).toEqual(['user.deactivate', 'user.activate'])
})

test('audit failure rolls back account creation, credentials and triggered session deletion', async () => {
  const { db, admin, me, audit } = fixture()
  db.exec(
    "CREATE TRIGGER reject_audit BEFORE INSERT ON admin_audit BEGIN SELECT RAISE(ABORT,'audit failure'); END",
  )
  const result = await admin('POST', 'users', { username: 'carol', password })
  expect(result.statusCode).toBe(500)
  expect(result.json()).toEqual({ error: 'admin_failed' })
  expect(db.all('SELECT id FROM users')).toHaveLength(2)
  expect(db.all('SELECT user_id FROM local_credentials')).toHaveLength(2)
  expect((await admin('PATCH', 'users/b', { active: false })).statusCode).toBe(500)
  expect((await me(bobCookie)).statusCode).toBe(200)
  expect(audit()).toEqual([])
})

test('losing owner membership while hashing prevents a pending password reset', async () => {
  const { db, admin, me, audit } = fixture()
  await admin('PUT', 'groups/owner/members/b')
  const hash = credentials.hashPassword
  const spy = vi.spyOn(credentials, 'hashPassword').mockImplementationOnce(async (secret) => {
    const result = await hash(secret)
    db.run("DELETE FROM memberships WHERE group_id='owner' AND user_id=?", ownerId)
    return result
  })
  try {
    expect((await admin('POST', 'users/b/password', { password: 'replacement' })).statusCode).toBe(
      403,
    )
    expect((await me(bobCookie)).statusCode).toBe(200)
    expect(audit().map((row) => row.action)).toEqual(['membership.add'])
  } finally {
    spy.mockRestore()
  }
})

test('invalid inputs and unknown targets never leak request bodies or create audit entries', async () => {
  const { admin, app, audit } = fixture()
  const malformed = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: { ...headers, cookie: ownerCookie, 'content-type': 'application/json' },
    payload: '{"password": synthetic-secret}',
  })
  expect(malformed.json()).toEqual({ error: 'invalid_request' })
  for (const bad of [
    { username: ' ', password },
    { username: 'test', password: '' },
    { username: 'test', password, active: true },
  ]) {
    expect((await admin('POST', 'users', bad)).statusCode).toBe(400)
  }
  expect((await admin('PATCH', 'users/b', { id: 'x' })).statusCode).toBe(400)
  expect((await admin('POST', 'users/b/password', { password: '' })).statusCode).toBe(400)
  expect((await admin('PUT', 'groups/owner/members/unknown')).json()).toEqual({
    error: 'user_not_found',
  })
  expect((await admin('PUT', 'groups/unknown/members/b')).json()).toEqual({
    error: 'group_not_found',
  })
  expect(audit()).toEqual([])
})

test('credential inputs remain usable in the browser and within the login request limit', async () => {
  const { admin, signIn, audit } = fixture()
  for (const username of ['a'.repeat(16400), 'two\nlines', 'ì'.repeat(8192)]) {
    expect((await admin('PATCH', 'users/b', { username })).statusCode).toBe(400)
  }
  expect((await admin('POST', 'users/b/password', { password: 'a\rb' })).statusCode).toBe(400)
  expect(audit()).toEqual([])
  expect((await signIn('bob')).statusCode).toBe(200)
  const username = 'a'.repeat(16382)
  expect((await admin('PATCH', 'users/b', { username })).statusCode).toBe(204)
  expect((await signIn(username)).statusCode).toBe(200)
})

function changeRequest() {
  return {
    method: 'POST' as const,
    url: '/api/auth/password',
    headers: { ...headers, cookie: bobCookie, 'x-nubbist-user': 'b' },
    payload: { currentPassword: password, newPassword: ' replacement ' },
  }
}

test('self-service requires a live session, same origin, matching account and strict input', async () => {
  const { app, me, audit } = fixture()
  const change = changeRequest()
  for (const [extra, expected] of [
    [{ cookie: '' }, 401],
    [{ origin: 'https://other.test' }, 403],
    [{ origin: '' }, 403],
    [{ 'x-nubbist-user': ownerId }, 409],
  ] as const) {
    const response = await app.inject({ ...change, headers: { ...change.headers, ...extra } })
    expect(response.statusCode).toBe(expected)
  }
  for (const extra of [
    { id: ownerId },
    { currentPassword: '' },
    { newPassword: '' },
    { newPassword: 'a'.repeat(16400) },
  ]) {
    const response = await app.inject({ ...change, payload: { ...change.payload, ...extra } })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: 'invalid_request' })
  }
  expect((await me(bobCookie)).statusCode).toBe(200)
  expect(audit()).toEqual([])
})

test('non-owner password change verifies the old password and revokes only their sessions', async () => {
  const { app, signIn, me, audit } = fixture()
  const change = changeRequest()
  const second = (await signIn('bob')).cookies[0]
  const wrong = await app.inject({
    ...change,
    payload: { ...change.payload, currentPassword: 'wrong' },
  })
  expect(wrong.statusCode).toBe(400)
  expect(wrong.json()).toEqual({ error: 'incorrect_password' })
  expect((await me(bobCookie)).statusCode).toBe(200)
  const response = await app.inject(change)
  expect(response.statusCode).toBe(204)
  expect(response.body).toBe('')
  expect(response.cookies[0]).toMatchObject({
    name: '__Host-nubbist',
    value: '',
    maxAge: 0,
    secure: true,
    httpOnly: true,
    sameSite: 'Strict',
  })
  expect((await me(bobCookie)).statusCode).toBe(401)
  expect((await me(`${second.name}=${second.value}`)).statusCode).toBe(401)
  expect((await me(ownerCookie)).statusCode).toBe(200)
  expect((await signIn('bob')).statusCode).toBe(401)
  expect((await signIn('bob', change.payload.newPassword)).statusCode).toBe(200)
  expect(audit()).toEqual([])
})

test('revocation while hashing cancels a self-service password change', async () => {
  const { app, db, signIn } = fixture()
  const hash = credentials.hashPassword
  const spy = vi.spyOn(credentials, 'hashPassword').mockImplementationOnce(async (secret) => {
    const result = await hash(secret)
    db.run("DELETE FROM sessions WHERE user_id = 'b'")
    return result
  })
  try {
    expect((await app.inject(changeRequest())).statusCode).toBe(401)
    expect((await signIn('bob')).statusCode).toBe(200)
  } finally {
    spy.mockRestore()
  }
})

test('failed session revocation rolls back the changed password', async () => {
  const { app, db, signIn, me } = fixture()
  db.exec(`CREATE TRIGGER stop_revoke BEFORE DELETE ON sessions
    BEGIN SELECT RAISE(ABORT, 'synthetic rollback'); END`)
  const result = await app.inject(changeRequest())
  expect(result.statusCode).toBe(500)
  expect(result.json()).toEqual({ error: 'authentication_failed' })
  expect((await me(bobCookie)).statusCode).toBe(200)
  expect((await signIn('bob')).statusCode).toBe(200)
})

test('incorrect password checks are limited per account without blocking login', async () => {
  const { app, signIn } = fixture()
  const spy = vi.spyOn(credentials, 'verifyPassword').mockResolvedValue(false)
  try {
    for (let i = 0; i < 5; i++) expect((await app.inject(changeRequest())).statusCode).toBe(400)
    const result = await app.inject(changeRequest())
    expect(result.statusCode).toBe(429)
    expect(result.headers['retry-after']).toBeDefined()
    expect(spy).toHaveBeenCalledTimes(5)
  } finally {
    spy.mockRestore()
  }
  expect((await signIn('bob')).statusCode).toBe(200)
})
