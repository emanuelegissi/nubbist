import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { decodePageRules, projectPages, registerTestPages, type TestPages } from '../src/access.js'
import { compareSchema, type FieldBinding } from '../src/comparison.js'
import type { TestCourseGrant } from '../src/courses.js'
import { migrateHome, migrations, openHome } from '../src/home.js'
import { importDocument } from '../src/import.js'
import { documentRegistry, managedDocumentPath } from '../src/registry.js'
import { createServer } from '../src/server.js'
import { openDatabase } from '../src/sqlite.js'
import { seed, session } from './owner.js'

const base = '/api/admin/documents'
const runtime = '/api/documents'
const origin = 'https://example.test'

function fixture(testCourseGrant?: TestCourseGrant) {
  const root = mkdtempSync(join(tmpdir(), 'nubbist-admission-'))
  const home = join(root, 'home.sqlite')
  const db = openHome(home)
  const alice = seed(db)
  const bob = session(db, 'b')
  db.exec("INSERT INTO groups VALUES ('g','Team')")
  const start = (pages?: TestPages) =>
    createServer(undefined, undefined, undefined, { home }, { courseGrant: testCourseGrant, pages })
  let app = start()
  onTestFinished(async () => {
    await app.close()
    db.close()
    rmSync(root, { recursive: true })
  })
  function load(name: string, record: string, extra = '') {
    const path = join(root, randomUUID())
    const source = openDatabase(path)
    try {
      source.exec(
        'CREATE TABLE courses(id INTEGER PRIMARY KEY, title TEXT NOT NULL, private_notes TEXT)',
      )
      source.run("INSERT INTO courses VALUES(1,?,'hidden')", record)
      if (extra) source.exec(extra)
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
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' = 'GET',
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
  const restart = async (pages?: TestPages) => {
    await app.close()
    app = start(pages)
  }
  const audit = () =>
    db.all(
      "SELECT actor_id,action,target_id,member_id,subject_group_id FROM admin_audit WHERE action <> 'document.import' ORDER BY id",
    )
  const query = (
    id: string,
    body: Record<string, unknown> = { entity: 'courses', limit: 10 },
    token = bob,
  ) => request(`${runtime}/${id}/query`, token, 'POST', body)
  const hasRuntimeRoute = () => app.hasRoute({ method: 'GET', url: '/api/documents/:id/runtime' })
  return {
    db,
    alice,
    bob,
    load,
    query,
    request,
    change,
    grant,
    list,
    get,
    restart,
    audit,
    root,
    hasRuntimeRoute,
  }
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

test('ordinary installations have no runtime metadata or course query route even for admitted owners', async () => {
  const f = fixture()
  const { id } = f.load('First', 'Safety')
  await f.change(id)
  await f.grant(id, 'users/a')
  const metadata = await f.request(`${runtime}/${id}/runtime`)
  expect(metadata.statusCode).toBe(404)
  expect(f.hasRuntimeRoute()).toBe(false)
  expect((await f.request(`${base}/${id}/preview/a`)).statusCode).toBe(404)
  expect((await f.query(id, undefined, f.alice)).statusCode).toBe(404)
})

test('course queries require independent live admission and an exact user and document grant', async () => {
  let grant: ReturnType<TestCourseGrant>
  const f = fixture(() => grant)
  const { id } = f.load('First', 'Fire safety')
  const other = f.load('Other', 'Data analysis')
  const denied = { error: 'document_not_found' }
  for (const doc of [id, other.id]) await f.change(doc)
  await f.grant(id)
  await f.grant(id, 'users/a')
  expect((await f.query(id)).json()).toEqual(denied)
  grant = { userId: 'b', documentId: id }
  expect((await f.query(id, undefined, f.alice)).json()).toEqual(denied)
  const first = await f.query(id)
  expect(first.headers['cache-control']).toBe('no-store')
  expect(first.json()).toEqual({
    complete: true,
    rows: [
      {
        key: [{ column: 'id', type: 'integer', value: '1' }],
        title: { state: 'valid', value: 'Fire safety' },
      },
    ],
  })
  for (const target of [other.id, randomUUID(), 'invalid']) {
    const response = await f.query(target)
    expect(response.statusCode).toBe(404)
    expect(response.json()).toEqual(denied)
  }
  grant = { userId: 'b', documentId: other.id }
  expect((await f.query(other.id)).json()).toEqual(denied)
  await f.grant(other.id)
  expect((await f.query(other.id)).json().rows[0].title.value).toBe('Data analysis')
  expect((await f.query(id)).json()).toEqual(denied)
  grant = undefined
  expect((await f.query(other.id)).json()).toEqual(denied)
})

test('an invalid widget registration prevents the test server from becoming ready', async () => {
  const pages = {
    documentId: randomUUID(),
    entries: [],
    rules: [],
    widgets: [{ id: 'grid', title: 'Grid', pageId: 'missing' }],
  }
  const app = createServer(undefined, undefined, undefined, {}, { pages })
  onTestFinished(() => app.close())
  await expect(app.ready()).rejects.toThrow('Unknown fixture source page')
})

test('runtime metadata requires a live session and admission to the configured document', async () => {
  const f = fixture()
  const { id } = f.load('Training', 'Fire safety')
  const other = f.load('Other', 'Private')
  await f.restart({ documentId: id, entries: [], rules: [] })
  const url = `${runtime}/${id}/runtime`
  expect((await f.request(url, '')).statusCode).toBe(401)
  expect(f.hasRuntimeRoute()).toBe(true)
  await f.change(id)
  const denied = await f.request(url, f.bob)
  expect(denied.statusCode).toBe(404)
  expect(denied.json()).toEqual({ error: 'document_not_found' })
  await f.change(other.id)
  await f.grant(other.id)
  expect((await f.request(`${runtime}/${other.id}/runtime`, f.bob)).json()).toEqual(denied.json())
  await f.grant(id)
  expect((await f.request(url, f.bob)).statusCode).toBe(200)
  expect((await f.change(id, 'pending_review')).statusCode).toBe(204)
  expect((await f.request(url, f.bob)).statusCode).toBe(404)
})

test('runtime navigation filters links and rechecks mixed groups in the same session', async () => {
  const f = fixture()
  const { id } = f.load('Training', 'Fire safety')
  await f.change(id)
  await f.grant(id)
  const document = {
    documentId: id,
    entries: [
      { id: 'courses', title: 'Courses', listed: true, links: ['details', 'payroll'] },
      { id: 'details', title: 'Details', listed: false },
      { id: 'payroll', title: 'Private salaries', listed: true },
    ],
  }
  const page = { resource: { type: 'page', id: 'courses' }, operation: 'view' }
  const allow = { ...page, subject: { type: 'group', id: 'managers' }, effect: 'allow' }
  const deny = { ...page, subject: { type: 'group', id: 'employees' }, effect: 'deny' }
  f.db.exec("INSERT INTO groups VALUES ('managers','Managers'),('employees','Employees')")
  const rules = decodePageRules(f.db, document, [
    allow,
    deny,
    { ...allow, resource: { type: 'page', id: 'details' } },
  ])
  await f.restart({ ...document, rules })
  const read = async (token = f.bob) => {
    const response = await f.request(`${runtime}/${id}/runtime`, token)
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    return response.json()
  }
  expect(await read()).toEqual({ sidebar: [] })
  f.db.exec("INSERT INTO memberships VALUES ('employees','b'),('managers','b')")
  expect(await read()).toEqual({ sidebar: [] })
  f.db.exec("DELETE FROM memberships WHERE group_id='employees' AND user_id='b'")
  const courses = { id: 'courses', title: 'Courses' }
  expect(await read()).toEqual({
    sidebar: [courses],
    requested: { ...courses, links: [{ id: 'details', title: 'Details' }] },
  })
  await f.grant(id, 'users/a')
  expect(await read(f.alice)).toEqual({ sidebar: [] })
  f.db.exec("DELETE FROM memberships WHERE group_id='managers' AND user_id='b'")
  expect(await read()).toEqual({ sidebar: [] })
  expect((await f.get(id)).statusCode).toBe(200)
})

test('runtime and owner preview open unlisted pages without launch fallback', async () => {
  const f = fixture()
  const { id } = f.load('Training', 'Fire safety')
  await f.change(id)
  await f.grant(id)
  f.db.exec("INSERT INTO memberships VALUES ('g','b')")
  const courses = { id: 'courses', title: 'Courses' }
  const details = { id: 'details', title: 'Course details' }
  const view = { documentId: id, operation: 'view', effect: 'allow' } as const
  await f.restart({
    documentId: id,
    defaultId: courses.id,
    entries: [
      { ...courses, listed: true },
      { ...details, listed: false, links: ['courses', 'payroll'] },
      { id: 'payroll', title: 'Private salaries', listed: true },
    ],
    rules: [
      { ...view, resource: { type: 'page', id: courses.id }, subject: { type: 'user', id: 'b' } },
      { ...view, resource: { type: 'page', id: details.id }, subject: { type: 'group', id: 'g' } },
    ],
  })
  const url = `${runtime}/${id}/runtime`
  const open = (query: string) => f.request(`${url}?pageId=${query}`, f.bob)
  const previewUrl = `${base}/${id}/preview/b`
  const preview = (query: string) => f.request(`${previewUrl}?pageId=${query}`)
  const direct = await preview('details')
  expect(direct.statusCode).toBe(200)
  expect(direct.json()).toEqual({ page: details.id, links: [courses.id] })
  expect((await f.request(`${previewUrl}?pageId=details`, f.bob)).statusCode).toBe(403)
  const response = await open('details')
  expect(response.statusCode).toBe(200)
  expect(response.json()).toEqual({
    sidebar: [courses],
    requested: { ...details, links: [courses] },
  })
  for (const query of ['', '%20', 'details&pageId=courses']) {
    for (const request of [open, preview]) {
      const invalid = await request(query)
      expect(invalid.statusCode).toBe(400)
      expect(invalid.json()).toEqual({ error: 'invalid_query' })
    }
  }

  f.db.exec("DELETE FROM memberships WHERE group_id='g' AND user_id='b'")
  for (const page of ['details', 'payroll', 'unknown']) {
    for (const request of [open, preview]) {
      const denied = await request(page)
      expect(denied.statusCode).toBe(404)
      expect(denied.json()).toEqual({ error: 'page_not_found' })
    }
  }
  expect((await f.request(url, f.bob)).json()).toEqual({ sidebar: [courses], requested: courses })
  expect((await f.request(previewUrl)).json()).toEqual({ page: courses.id })
  await f.grant(id, 'users/b', 'DELETE')
  expect((await open('courses')).json()).toEqual({ error: 'document_not_found' })
  expect((await preview('courses')).json()).toEqual({ error: 'preview_unavailable' })
})

test('runtime widget summaries follow the selected page and current membership', async () => {
  const f = fixture()
  const { id } = f.load('Training', 'Fire safety')
  await f.change(id)
  await f.grant(id)
  f.db.exec("INSERT INTO memberships VALUES ('g','b')")
  const courses = { id: 'courses', title: 'Courses' }
  const details = { id: 'details', title: 'Details' }
  const grid = { id: 'grid', title: 'Course list' }
  const roster = { id: 'roster', title: 'Roster', icon: 'people', description: 'Participants' }
  const view = {
    documentId: id,
    operation: 'view',
    effect: 'allow',
    subject: { type: 'user', id: 'b' },
  } as const
  await f.restart({
    documentId: id,
    entries: [
      { ...courses, listed: true, links: [details.id] },
      { ...details, listed: false },
    ],
    widgets: [
      { ...grid, pageId: courses.id },
      { ...roster, pageId: details.id },
      { id: 'notes', pageId: details.id, title: 'Private notes', description: 'Restricted help' },
    ],
    rules: [
      { ...view, resource: { type: 'page', id: courses.id } },
      { ...view, resource: { type: 'page', id: details.id } },
      { ...view, resource: { type: 'widget', id: grid.id } },
      { ...view, resource: { type: 'widget', id: roster.id }, subject: { type: 'group', id: 'g' } },
    ],
  })
  const read = async (query = '') => {
    const response = await f.request(`${runtime}/${id}/runtime${query}`, f.bob)
    expect(response.statusCode).toBe(200)
    return response.json()
  }
  expect(await read()).toEqual({
    sidebar: [courses],
    requested: { ...courses, links: [details], widgets: [grid] },
  })
  expect(await read('?pageId=details')).toEqual({
    sidebar: [courses],
    requested: { ...details, widgets: [roster] },
  })
  f.db.exec("DELETE FROM memberships WHERE group_id='g' AND user_id='b'")
  expect(await read('?pageId=details')).toEqual({
    sidebar: [courses],
    requested: { ...details, widgets: [] },
  })
})

test('administrator preview checks the actor and active target independently on each request', async () => {
  const f = fixture()
  const { id } = f.load('Training', 'Fire safety')
  const url = `${base}/${id}/preview/b`
  await f.restart({
    documentId: id,
    entries: [{ id: 'owners', title: 'Owners only', listed: true }],
    rules: [
      {
        documentId: id,
        operation: 'view',
        effect: 'allow',
        resource: { type: 'page', id: 'owners' },
        subject: { type: 'group', id: 'owner' },
      },
    ],
  })
  await f.change(id)
  expect((await f.request(url, '')).statusCode).toBe(401)
  expect((await f.request(url, f.bob)).statusCode).toBe(403)
  expect(
    (await f.request(url, f.alice, 'GET', undefined, { origin: 'https://other.test' })).statusCode,
  ).toBe(403)
  const unavailable = async () => {
    const response = await f.request(url)
    expect(response.statusCode).toBe(404)
    expect(response.json()).toEqual({ error: 'preview_unavailable' })
  }
  await unavailable()
  await f.grant(id, 'groups/g')
  f.db.exec("INSERT INTO memberships VALUES ('g','b')")
  const response = await f.request(url)
  expect(response.statusCode).toBe(200)
  expect(response.json()).toEqual({})
  f.db.exec("UPDATE users SET active=0 WHERE id='b'")
  await unavailable()
  f.db.exec("UPDATE users SET active=1 WHERE id='b'")
  await f.grant(id, 'groups/g', 'DELETE')
  await unavailable()
})

test('effective-access preview matches runtime page and field visibility as memberships change', async () => {
  const f = fixture()
  const { id } = f.load('Training', 'Fire safety')
  await f.change(id)
  await f.grant(id)
  f.db.exec(`INSERT INTO groups VALUES ('readers','Readers');
    INSERT INTO memberships VALUES ('readers','b'),('g','b')`)
  const page = { id: 'courses', title: 'Courses' }
  const grid = { id: 'grid', title: 'Course list' }
  const title = { id: 'title', title: 'Course title', icon: 'text', description: 'Course name' }
  const fields = [
    title,
    { id: 'notes', title: 'Private notes' },
    { id: 'new', title: 'Unapproved' },
  ]
  const view = {
    documentId: id,
    operation: 'view',
    effect: 'allow',
    subject: { type: 'user', id: 'b' },
  } as const
  const read = { ...view, operation: 'read' } as const
  const pages: TestPages = {
    documentId: id,
    entries: [{ ...page, listed: true }],
    widgets: [
      { ...grid, pageId: page.id, binding: { entityId: 'courses', fields } },
      { id: 'hidden', title: 'Hidden', pageId: page.id, binding: { entityId: 'staff', fields } },
    ],
    rules: [
      {
        ...view,
        resource: { type: 'page', id: page.id },
        subject: { type: 'group', id: 'readers' },
      },
      { ...view, resource: { type: 'widget', id: grid.id } },
      {
        ...read,
        subject: { type: 'group', id: 'g' },
        resource: { type: 'entity', id: 'courses' },
        approvedFieldIds: ['title', 'notes'],
      },
      { ...read, effect: 'deny', resource: { type: 'field', entityId: 'courses', id: 'notes' } },
      {
        ...read,
        resource: { type: 'entity', id: 'staff' },
        approvedFieldIds: ['title', 'notes', 'new'],
      },
    ],
  }
  await f.restart(pages)
  const document = registerTestPages(pages)
  function visibleIds({ requested }: ReturnType<typeof projectPages>) {
    if (!requested) return undefined
    return {
      page: requested.id,
      widgets: requested.widgets?.map((widget) => ({
        id: widget.id,
        fields: widget.fields?.map((field) => field.id),
      })),
    }
  }
  // The preview uses hypothetical groups. The HTTP request always uses live membership.
  const preview = (...groups: string[]) => visibleIds(projectPages('b', new Set(groups), document))
  const metadata = async (expected: ReturnType<typeof preview>) => {
    const response = await f.request(`${runtime}/${id}/runtime`, f.bob)
    expect(response.statusCode).toBe(200)
    const result = response.json()
    expect(visibleIds(result)).toEqual(expected)
    const ownerPreview = await f.request(`${base}/${id}/preview/b`)
    expect(ownerPreview.statusCode).toBe(200)
    expect(ownerPreview.headers['cache-control']).toBe('no-store')
    expect(ownerPreview.json()).toEqual(expected ?? {})
    return result
  }
  const withoutFields = preview('readers')
  const withoutPage = preview()
  expect(await metadata(preview('readers', 'g'))).toEqual({
    sidebar: [page],
    requested: { ...page, widgets: [{ ...grid, fields: [title] }] },
  })
  f.db.exec("DELETE FROM memberships WHERE group_id='g' AND user_id='b'")
  expect(await metadata(withoutFields)).toEqual({
    sidebar: [page],
    requested: { ...page, widgets: [{ ...grid, fields: [] }] },
  })
  f.db.exec("DELETE FROM memberships WHERE group_id='readers' AND user_id='b'")
  expect(await metadata(withoutPage)).toEqual({ sidebar: [] })
  expect((await f.get(id)).statusCode).toBe(200)
})

test('runtime metadata retains only approved bindings when a course field changes column', async () => {
  const f = fixture()
  const { id, report } = f.load('Training', 'Fire safety')
  await f.change(id)
  await f.grant(id)
  const key = { fieldId: 'key', source: 'courses', column: 'id', mapping: { codec: 'int64' } }
  const label = { fieldId: 'label', source: 'courses', column: 'title', mapping: { codec: 'text' } }
  const notes = { ...label, column: 'private_notes' }
  const page = { id: 'list', title: 'Courses' }
  const grid = { id: 'grid', title: 'Course list' }
  const view = {
    documentId: id,
    operation: 'view',
    effect: 'allow',
    subject: { type: 'user', id: 'b' },
  } as const

  async function metadata(approved: FieldBinding, current: FieldBinding) {
    // Only the mapping changes. Both columns exist in the same inspected snapshot.
    const { retained } = compareSchema(report, report, [key, approved], [key, current])
    const fields = [
      { id: key.fieldId, title: 'Number' },
      { id: current.fieldId, title: 'Label' },
    ]
    await f.restart({
      documentId: id,
      entries: [{ ...page, listed: true }],
      widgets: [{ ...grid, pageId: page.id, binding: { entityId: 'courses', fields } }],
      rules: [
        { ...view, resource: { type: 'page', id: page.id } },
        { ...view, resource: { type: 'widget', id: grid.id } },
        {
          ...view,
          operation: 'read',
          resource: { type: 'entity', id: 'courses' },
          approvedFieldIds: retained,
        },
      ],
    })
    const response = await f.request(`${runtime}/${id}/runtime`, f.bob)
    expect(response.statusCode).toBe(200)
    return response.json()
  }

  const number = { id: 'key', title: 'Number' }
  const both = {
    sidebar: [page],
    requested: {
      ...page,
      widgets: [{ ...grid, fields: [number, { id: 'label', title: 'Label' }] }],
    },
  }
  expect(await metadata(label, label)).toEqual(both)
  expect(await metadata(label, notes)).toEqual({
    sidebar: [page],
    requested: { ...page, widgets: [{ ...grid, fields: [number] }] },
  })
  expect(await metadata(notes, notes)).toEqual(both)
})

test('owner preview and runtime agree on navigation after destination and action revocation', async () => {
  const f = fixture()
  const { id } = f.load('Training', 'Fire safety')
  await f.change(id)
  await f.grant(id)
  f.db.exec(`INSERT INTO groups VALUES ('operators','Operators');
    INSERT INTO memberships VALUES ('g','b'), ('operators','b')`)
  const courses = { id: 'courses', title: 'Courses' }
  const details = { id: 'details', title: 'Details' }
  const open = { id: 'open', title: 'Open details', destinationId: details.id }
  const view = {
    documentId: id,
    operation: 'view',
    effect: 'allow',
    subject: { type: 'user', id: 'b' },
  } as const
  const execute = (id: string) =>
    ({
      ...view,
      operation: 'execute',
      resource: { type: 'action', id },
      subject: { type: 'group', id: 'operators' },
    }) as const
  await f.restart({
    documentId: id,
    entries: [
      { ...courses, listed: true, links: [details.id, 'payroll', 'unknown'] },
      { ...details, listed: false },
      { id: 'payroll', title: 'Private salaries', listed: false },
    ],
    actions: [
      { ...open, pageId: courses.id },
      { ...open, pageId: courses.id, id: 'no-grant' },
      { ...open, pageId: courses.id, id: 'private', destinationId: 'payroll' },
      { ...open, pageId: courses.id, id: 'broken', destinationId: 'unknown' },
      { ...open, pageId: details.id, id: 'back', destinationId: courses.id },
    ],
    rules: [
      { ...view, resource: { type: 'page', id: courses.id } },
      { ...view, resource: { type: 'page', id: details.id }, subject: { type: 'group', id: 'g' } },
      execute('open'),
      execute('private'),
      execute('broken'),
      execute('back'),
    ],
  })
  async function checkNavigation(links: (typeof details)[], actions: (typeof open)[]) {
    const response = await f.request(`${runtime}/${id}/runtime`, f.bob)
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({
      sidebar: [courses],
      requested: { ...courses, links, actions },
    })
    const preview = await f.request(`${base}/${id}/preview/b`)
    expect(preview.statusCode).toBe(200)
    expect(preview.json()).toEqual({
      page: courses.id,
      links: links.map((link) => link.id),
      actions: actions.map((action) => action.id),
    })
  }
  await checkNavigation([details], [open])
  f.db.exec("DELETE FROM memberships WHERE group_id='g' AND user_id='b'")
  await checkNavigation([], [])
  f.db.exec(`INSERT INTO memberships VALUES ('g','b');
    DELETE FROM memberships WHERE group_id='operators' AND user_id='b'`)
  await checkNavigation([details], [])
})

test('revocation, suspension, membership, origin and session checks apply on every page', async () => {
  let id = ''
  const f = fixture(() => ({ userId: 'b', documentId: id }))
  id = f.load('First', 'Fire safety').id
  await f.grant(id, 'groups/g')
  f.db.exec("INSERT INTO memberships VALUES('g','b')")
  expect((await f.query(id)).statusCode).toBe(404)
  await f.change(id)
  await f.restart()
  expect((await f.query(id)).statusCode).toBe(200)
  f.db.exec("DELETE FROM memberships WHERE group_id='g'")
  expect((await f.query(id)).statusCode).toBe(404)
  await f.grant(id)
  expect((await f.query(id)).statusCode).toBe(200)
  await f.grant(id, 'users/b', 'DELETE')
  expect((await f.query(id)).statusCode).toBe(404)
  await f.grant(id)
  await f.change(id, 'pending_review')
  expect((await f.query(id)).statusCode).toBe(404)
  await f.change(id)
  expect(
    (
      await f.request(
        `${runtime}/${id}/query`,
        f.bob,
        'POST',
        { entity: 'courses', limit: 1 },
        { origin: 'https://other.test' },
      )
    ).statusCode,
  ).toBe(403)
  f.db.exec("DELETE FROM sessions WHERE user_id='b'")
  expect((await f.query(id)).statusCode).toBe(401)
})

test('bounded keyset pages preserve signed integer keys and redact incompatible values', async () => {
  let id = ''
  const f = fixture(() => ({ userId: 'b', documentId: id }))
  id = f.load(
    'Test',
    'Safety',
    `INSERT INTO courses VALUES
    (-9223372036854775808,'First',NULL),(9007199254740993,X'010203',NULL),(9223372036854775807,'Last',NULL)`,
  ).id
  await f.grant(id)
  await f.change(id)
  const page = { entity: 'courses', limit: 3 }
  const first = (await f.query(id, page)).json()
  expect(first.complete).toBe(false)
  expect(first.rows[0].key[0].value).toBe('-9223372036854775808')
  expect(first.rows[2].title).toEqual({ state: 'invalid' })
  expect(first.next[0].value).toBe('9007199254740993')
  const last = (await f.query(id, { ...page, after: first.next })).json()
  expect(last.complete).toBe(false)
  expect(last.next).toBeUndefined()
  expect(last.rows.map((r: { key: { value: string }[] }) => r.key[0].value)).toEqual([
    '9223372036854775807',
  ])
  for (const change of [
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { entity: 'other' },
    { sql: 'private' },
    { fields: ['private_notes'] },
    { after: [{ ...first.next[0], value: '9223372036854775808' }] },
  ]) {
    expect((await f.query(id, { ...page, ...change })).statusCode).toBe(400)
  }
})

test('a different courses definition fails closed without disclosing SQL or paths', async () => {
  let id = ''
  const f = fixture(() => ({ userId: 'b', documentId: id }))
  id = f.load(
    'Test',
    'Safety',
    'ALTER TABLE courses RENAME TO original; CREATE VIEW courses AS SELECT id,private_notes AS title FROM original',
  ).id
  await f.grant(id)
  expect((await f.change(id)).statusCode).toBe(204)
  const result = await f.query(id)
  expect(result.statusCode).toBe(409)
  expect(result.json()).toEqual({ error: 'document_unavailable' })
})
