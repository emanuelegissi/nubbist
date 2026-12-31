import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { migrateHome, migrations, openHome } from '../src/home.js'
import { importDocument } from '../src/import.js'
import { documentRegistry, managedDocumentPath } from '../src/registry.js'
import { createServer } from '../src/server.js'
import { openDatabase } from '../src/sqlite.js'
import { seed, session } from './owner.js'

const base = '/api/admin/documents'
const runtime = '/api/documents'
const origin = 'https://example.test'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'nubbist-admission-'))
  const home = join(root, 'home.sqlite')
  const db = openHome(home)
  const alice = seed(db)
  const bob = session(db, 'b')
  db.exec("INSERT INTO groups VALUES ('g','Team')")
  const start = () => createServer(undefined, undefined, undefined, { home })
  let app = start()
  onTestFinished(async () => {
    await app.close()
    db.close()
    rmSync(root, { recursive: true })
  })
  function load(name: string, record: string) {
    const path = join(root, randomUUID())
    const source = openDatabase(path)
    try {
      source.exec('CREATE TABLE courses(id INTEGER PRIMARY KEY, title TEXT NOT NULL)')
      source.run('INSERT INTO courses VALUES(1,?)', record)
    } finally {
      source.close()
    }
    const result = importDocument(db, alice, name, readFileSync(path), { instanceDirectory: root })
    if (!result.ok) throw Error(result.code)
    return result
  }
  function request(
    url: string,
    token = alice,
    method: 'GET' | 'PUT' | 'DELETE' | 'PATCH' = 'GET',
    payload?: Record<string, unknown>,
    headers: Record<string, string> = {},
  ) {
    return app.inject({
      url,
      method,
      payload,
      headers: { host: 'example.test', origin, cookie: `__Host-nubbist=${token}`, ...headers },
    })
  }
  const change = (id: string, state = 'active') =>
    request(`${base}/${id}`, alice, 'PATCH', { state })
  const grant = (id: string, subject = 'users/b', method: 'PUT' | 'DELETE' = 'PUT') =>
    request(`${base}/${id}/grants/${subject}`, alice, method)
  const list = async (token = bob) => (await request(runtime, token)).json()
  const get = (id: string, token = bob) => request(`${runtime}/${id}`, token)
  const restart = async () => {
    await app.close()
    app = start()
  }
  const audit = () =>
    db.all(
      "SELECT actor_id,action,target_id,member_id,subject_group_id FROM admin_audit WHERE action <> 'document.import' ORDER BY id",
    )
  return { db, alice, bob, load, request, change, grant, list, get, restart, audit, root }
}

test('v6 migration preserves inspection bytes and provenance and enforces grant references', () => {
  const db = openDatabase(':memory:')
  onTestFinished(() => db.close())
  migrateHome(db, migrations.slice(0, 6))
  const token = seed(db)
  const id = randomUUID()
  const json = '{ "sources": [] }'
  db.run("INSERT INTO documents VALUES (?,'Legacy',123,'a','pending_review',?)", id, json)
  const before = db.all('SELECT * FROM documents')
  migrateHome(db, migrations)
  expect(db.all('SELECT * FROM documents')).toEqual(before)
  expect(documentRegistry(db, token).report(id)).toEqual({ sources: [] })
  expect(db.all('SELECT * FROM document_grants')).toEqual([])
  for (const args of [
    [id, null, null],
    [id, 'b', 'owner'],
    [id, 'absent', null],
    [id, null, 'absent'],
    [randomUUID(), 'b', null],
  ]) {
    expect(() => db.run('INSERT INTO document_grants VALUES(?,?,?)', ...args)).toThrow()
  }
  expect(db.all('PRAGMA foreign_key_check')).toEqual([])
})

test('same-schema imports remain undiscoverable by ID without active admission, even for owners', async () => {
  const f = fixture()
  const first = f.load('First', 'Fire safety')
  const other = f.load('Other', 'Data analysis')
  expect(first.report).toEqual(other.report)
  const { id } = first
  const visible = { id, name: 'First' }
  const admin = await f.request(base)
  expect(admin.json()).toEqual(
    [first, other].map((doc) => ({
      id: doc.id,
      name: doc === first ? 'First' : 'Other',
      state: 'pending_review',
      registeredBy: 'a',
      registeredAt: expect.any(Number),
    })),
  )
  expect((await f.request(`${base}/${id}/report`)).json()).toEqual(first.report)
  expect((await f.grant(id)).statusCode).toBe(204)
  expect(await f.list()).toEqual([])
  const pending = await f.get(id)
  expect(pending.statusCode).toBe(404)
  expect((await f.change(id)).statusCode).toBe(204)
  expect((await f.change(other.id)).statusCode).toBe(204)
  for (const target of [other.id, randomUUID(), 'invalid']) {
    const denied = await f.get(target)
    expect(denied.statusCode).toBe(404)
    expect(denied.body).toBe(pending.body)
  }
  expect(await f.list(f.alice)).toEqual([])
  expect((await f.get(id, f.alice)).statusCode).toBe(404)
  expect((await f.request(`${base}/${id}/report`, f.bob)).statusCode).toBe(403)
  expect(await f.list()).toEqual([visible])
  const response = await f.get(id)
  expect(response.json()).toEqual(visible)
  expect(response.headers['cache-control']).toBe('no-store')
  await f.restart()
  expect(await f.list()).toEqual([visible])
  expect((await f.get(other.id)).statusCode).toBe(404)
  expect((await f.change(id, 'pending_review')).statusCode).toBe(204)
  expect(await f.list()).toEqual([])
  expect((await f.get(id)).statusCode).toBe(404)
  await f.change(id)
  expect(await f.list()).toEqual([visible])
  await f.grant(id, 'users/b', 'DELETE')
  expect(await f.list()).toEqual([])
  expect((await f.get(id)).statusCode).toBe(404)
})

test('live group and direct grants are independent, stable and idempotent', async () => {
  const f = fixture()
  const { id } = f.load('Courses', 'Alpha')
  await f.change(id)
  await f.change(id)
  const group = 'groups/g'
  const members = '/api/admin/groups/g/members/b'
  const visible = [{ id, name: 'Courses' }]
  for (let i = 0; i < 2; i++) expect((await f.grant(id, group)).statusCode).toBe(204)
  expect(await f.list()).toEqual([])
  expect((await f.request('/api/admin/groups/g', f.alice, 'DELETE')).statusCode).toBe(409)
  await f.request(members, f.alice, 'PUT')
  expect((await f.get(id)).json()).toEqual(visible[0])
  await f.request('/api/admin/groups/g', f.alice, 'PATCH', { name: 'Renamed' })
  expect(await f.list()).toEqual(visible)
  await f.request(members, f.alice, 'DELETE')
  expect((await f.get(id)).statusCode).toBe(404)
  expect(await f.list()).toEqual([])
  await f.request(members, f.alice, 'PUT')
  await f.grant(id)
  expect(await f.list()).toEqual(visible)
  expect((await f.request(`${base}/${id}/grants`)).json()).toEqual([
    { userId: null, groupId: 'g' },
    { userId: 'b', groupId: null },
  ])
  await f.grant(id, 'users/b', 'DELETE')
  expect(await f.list()).toEqual(visible)
  for (let i = 0; i < 2; i++) expect((await f.grant(id, group, 'DELETE')).statusCode).toBe(204)
  expect(await f.list()).toEqual([])
  expect((await f.get(id)).statusCode).toBe(404)
  await f.request(members, f.alice, 'DELETE')
  expect((await f.request('/api/admin/groups/g', f.alice, 'DELETE')).statusCode).toBe(204)
  expect(f.audit().filter((row) => row.target_id === id)).toEqual(
    [
      ['document.activate', null, null],
      ['document.grant', null, 'g'],
      ['document.grant', 'b', null],
      ['document.revoke', 'b', null],
      ['document.revoke', null, 'g'],
    ].map(([action, member_id, subject_group_id]) => ({
      actor_id: 'a',
      action,
      target_id: id,
      member_id,
      subject_group_id,
    })),
  )
})

test('all admission administration uses live ownership, origin and session checks', async () => {
  const f = fixture()
  const { id } = f.load('Courses', 'Alpha')
  const item = `${base}/${id}`
  const path = `${item}/grants/users/b`
  for (const [url, method] of [
    [base, 'GET'],
    [item, 'PATCH'],
    [`${item}/report`, 'GET'],
    [`${item}/grants`, 'GET'],
    [path, 'PUT'],
    [path, 'DELETE'],
  ] as const) {
    expect((await f.request(url, f.bob, method)).statusCode).toBe(403)
    expect((await f.request(url, '', method)).statusCode).toBe(401)
  }
  expect(
    (await f.request(path, f.alice, 'PUT', undefined, { origin: 'https://other.test' })).statusCode,
  ).toBe(403)
  expect(
    (await f.request(path, f.alice, 'PUT', undefined, { 'x-nubbist-user': 'b' })).statusCode,
  ).toBe(409)
  expect(
    (await f.request(item, f.alice, 'PATCH', { state: 'active', override: true })).statusCode,
  ).toBe(400)
  expect((await f.grant(id, 'groups/missing')).statusCode).toBe(404)
  expect((await f.grant(id, 'users/missing')).statusCode).toBe(404)
  expect((await f.grant(id, 'roles/owner')).statusCode).toBe(400)
  expect((await f.grant(randomUUID())).statusCode).toBe(404)
  f.db.exec(
    "INSERT INTO memberships VALUES('owner','b'); DELETE FROM memberships WHERE user_id='a'",
  )
  expect((await f.change(id)).statusCode).toBe(403)
  expect(f.audit()).toEqual([])
})

test('expired, missing and inactive sessions cannot list or open documents', async () => {
  const f = fixture()
  const { id } = f.load('Courses', 'Alpha')
  await f.grant(id)
  await f.change(id)
  expect((await f.get(id)).statusCode).toBe(200)
  f.db.exec('UPDATE sessions SET expires_at=0')
  for (const token of ['', f.bob]) {
    expect((await f.request(runtime, token)).statusCode).toBe(401)
    expect((await f.get(id, token)).statusCode).toBe(401)
  }
  expect((await f.request(base)).statusCode).toBe(401)
  f.db.exec("UPDATE users SET active=0 WHERE id='b'")
  const inactive = session(f.db, 'b')
  expect((await f.request(runtime, inactive)).statusCode).toBe(401)
  expect((await f.get(id, inactive)).statusCode).toBe(401)
})

test('incomplete registrations and mismatched or absent managed copies cannot activate', async () => {
  const f = fixture()
  const stub = documentRegistry(f.db, f.alice).create('Placeholder')
  expect((await f.change(stub)).statusCode).toBe(409)
  const { id } = f.load('Courses', 'Alpha')
  const other = f.load('Other', 'Beta')
  const file = join(f.root, managedDocumentPath(id))
  renameSync(file, join(f.root, 'saved'))
  expect((await f.change(id)).statusCode).toBe(409)
  renameSync(join(f.root, managedDocumentPath(other.id)), file)
  expect((await f.change(id)).statusCode).toBe(409)
  expect(f.db.all("SELECT id FROM documents WHERE state='active'")).toEqual([])
  expect(f.audit().map((row) => row.action)).toEqual(['document.register'])
})

test('an audit failure rolls back state changes, admission and revocation', async () => {
  const f = fixture()
  const { id } = f.load('Courses', 'Alpha')
  const reject =
    "CREATE TRIGGER reject_audit BEFORE INSERT ON admin_audit BEGIN SELECT RAISE(ABORT,'audit failure'); END"
  f.db.exec(reject)
  expect((await f.change(id)).statusCode).toBe(500)
  expect((await f.grant(id)).statusCode).toBe(500)
  expect(f.db.all('SELECT * FROM document_grants')).toEqual([])
  expect(documentRegistry(f.db, f.alice).get(id)?.state).toBe('pending_review')
  expect(f.audit()).toEqual([])
  f.db.exec('DROP TRIGGER reject_audit')
  await f.change(id)
  await f.grant(id)
  f.db.exec(reject)
  expect((await f.grant(id, 'users/b', 'DELETE')).statusCode).toBe(500)
  expect((await f.change(id, 'pending_review')).statusCode).toBe(500)
  expect((await f.get(id)).statusCode).toBe(200)
  expect(f.audit().map((row) => row.action)).toEqual(['document.activate', 'document.grant'])
})
