import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { migrateHome, migrations, openHome } from '../src/home.js'
import { documentRegistry, managedDocumentPath } from '../src/registry.js'
import { createServer } from '../src/server.js'
import { type Home, revokeSession } from '../src/sessions.js'
import { openDatabase } from '../src/sqlite.js'

function session(db: Home, user: string) {
  const token = randomBytes(32).toString('base64url')
  db.run(
    'INSERT INTO sessions VALUES (?, ?, ?)',
    createHash('sha256').update(token).digest(),
    user,
    Date.now() + 60000,
  )
  return token
}

function seed(db: Home) {
  db.exec(`
    INSERT INTO users (id, username) VALUES ('a','alice'), ('b','bob');
    INSERT INTO memberships VALUES ('owner','a');
  `)
  return session(db, 'a')
}

function fixture() {
  const db = openHome(':memory:')
  onTestFinished(() => db.close())
  const token = seed(db)
  const registry = documentRegistry(db, token)
  const audit = () =>
    db.all('SELECT actor_id, action, target_id, member_id, created_at FROM admin_audit ORDER BY id')
  return { db, token, registry, audit }
}

test('v4 upgrades without losing sessions or audit and v5 persists only home metadata', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'nubbist-registry-'))
  const home = join(directory, 'home.sqlite')
  onTestFinished(() => rmSync(directory, { recursive: true }))
  const initial = openDatabase(home)
  migrateHome(initial, migrations.slice(0, 4))
  const token = seed(initial)
  initial.exec(
    "INSERT INTO admin_audit (actor_id, action, target_id, created_at) VALUES ('a','user.create','b',1)",
  )
  initial.close()
  const db = openHome(home)
  let id: string
  try {
    expect(db.get('PRAGMA user_version')?.user_version).toBe(5n)
    const registry = documentRegistry(db, token)
    expect(registry.list()).toEqual([])
    id = registry.create('Training')
    registry.rename(id, 'Courses')
  } finally {
    db.close()
  }
  const reopened = openHome(home)
  try {
    const registry = documentRegistry(reopened, token)
    expect(registry.get(id)).toMatchObject({
      id,
      name: 'Courses',
      registeredBy: 'a',
      state: 'pending_review',
    })
    expect(registry.list()).toEqual([registry.get(id)])
    expect(reopened.all('SELECT action FROM admin_audit ORDER BY id')).toEqual([
      { action: 'user.create' },
      { action: 'document.register' },
      { action: 'document.rename' },
    ])
  } finally {
    reopened.close()
  }
  expect(readdirSync(directory)).toEqual(['home.sqlite'])

  const app = createServer(undefined, undefined, undefined, { home })
  try {
    const headers = {
      host: 'example.test',
      origin: 'https://example.test',
      cookie: `__Host-nubbist=${token}`,
    }
    expect((await app.inject({ url: '/api/auth/me', headers })).json().isOwner).toBe(true)
    for (const url of [
      '/api/documents',
      '/api/admin/documents',
      `/api/documents/${id}`,
      `/${managedDocumentPath(id)}`,
    ]) {
      expect((await app.inject({ url, headers })).statusCode).toBe(404)
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/admin/documents',
          headers,
          payload: { name: 'Placeholder' },
        })
      ).statusCode,
    ).toBe(404)
  } finally {
    await app.close()
  }
})

test('registration starts closed, preserves provenance on rename and audits effective changes', () => {
  const { db, registry, audit } = fixture()
  const id = registry.create('  Corsi di sicurezza  ')
  const row = registry.get(id)
  expect(row).toEqual({
    id,
    name: 'Corsi di sicurezza',
    registeredAt: expect.any(BigInt),
    registeredBy: 'a',
    state: 'pending_review',
  })
  expect(managedDocumentPath(id)).toBe(`documents/${id}.sqlite`)
  db.exec("INSERT INTO memberships VALUES ('owner','b')")
  const other = documentRegistry(db, session(db, 'b'))
  other.rename(id, 'Training')
  other.rename(id, ' Training ')
  expect(other.get(id)).toEqual({ ...row, name: 'Training' })
  expect(audit()).toEqual([
    {
      actor_id: 'a',
      action: 'document.register',
      target_id: id,
      member_id: null,
      created_at: row?.registeredAt,
    },
    {
      actor_id: 'b',
      action: 'document.rename',
      target_id: id,
      member_id: null,
      created_at: expect.any(BigInt),
    },
  ])
  const second = registry.create('Training')
  expect(second).not.toBe(id)
  expect(managedDocumentPath(second)).not.toBe(managedDocumentPath(id))
  expect(registry.list()).toHaveLength(2)
  expect(() => db.run('UPDATE documents SET id=? WHERE id=?', randomUUID(), id)).toThrow(
    /immutable/,
  )
  expect(() => db.exec("UPDATE documents SET state='open'")).toThrow(/CHECK/)
  expect(() => db.exec("UPDATE documents SET registered_by='unknown'")).toThrow(/FOREIGN KEY/)
})

test('malformed names and IDs cannot change registrations or select a storage path', () => {
  const { registry, audit } = fixture()
  const id = registry.create('Training')
  for (const name of ['', ' \t ', '.', '..', 'a\0b', 'a\nb', '../home.sqlite', 'C:\\test.sqlite']) {
    expect(() => registry.create(name)).toThrow(/Invalid document name/)
    expect(() => registry.rename(id, name)).toThrow(/Invalid document name/)
  }
  for (const invalid of [
    '',
    '..',
    '../home',
    '/tmp/home',
    'documents\\home',
    'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
    `${id}\0`,
    `${id}.sqlite`,
    `${id}\n`,
    '00000000-0000-0000-0000-000000000000',
  ]) {
    expect(() => managedDocumentPath(invalid)).toThrow(/Invalid document ID/)
    expect(() => registry.get(invalid)).toThrow(/Invalid document ID/)
    expect(() => registry.rename(invalid, 'New')).toThrow(/Invalid document ID/)
  }
  const unknown = randomUUID()
  expect(registry.get(unknown)).toBeUndefined()
  expect(() => registry.rename(unknown, 'New')).toThrow(/not found/)
  expect(registry.get(id)?.name).toBe('Training')
  expect(audit()).toHaveLength(1)
})

test('every registry operation requires a live active owner, even on an existing service', () => {
  const { db, registry, token, audit } = fixture()
  const id = registry.create('Training')
  const other = documentRegistry(db, session(db, 'b'))
  function denied(service: typeof registry, error: RegExp) {
    expect(() => service.list()).toThrow(error)
    expect(() => service.get(id)).toThrow(error)
    expect(() => service.rename(id, 'Other')).toThrow(error)
    expect(() => service.create('New')).toThrow(error)
  }
  denied(other, /owner_required/)
  db.exec("INSERT INTO memberships VALUES ('owner','b'); DELETE FROM memberships WHERE user_id='a'")
  expect(other.get(id)?.state).toBe('pending_review')
  denied(registry, /owner_required/)
  revokeSession(db, token)
  denied(registry, /authentication_failed/)
  expect(audit()).toHaveLength(1)
})

test('audit failure rolls back both registration and rename', () => {
  const { db, registry, audit } = fixture()
  const id = registry.create('Original')
  const before = audit()
  db.exec(
    "CREATE TRIGGER reject_audit BEFORE INSERT ON admin_audit BEGIN SELECT RAISE(ABORT,'audit failure'); END",
  )
  expect(() => registry.create('New')).toThrow(/audit failure/)
  expect(() => registry.rename(id, 'Changed')).toThrow(/audit failure/)
  expect(registry.list()).toEqual([expect.objectContaining({ id, name: 'Original' })])
  expect(audit()).toEqual(before)
})
