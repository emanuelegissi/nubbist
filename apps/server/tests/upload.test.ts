import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { expect, onTestFinished, test, vi } from 'vitest'
import { openManagedDocument } from '../src/document.js'
import { openHome } from '../src/home.js'
import * as importer from '../src/import.js'
import { createServer } from '../src/server.js'
import { openDatabase } from '../src/sqlite.js'
import { seed, session } from './owner.js'

const url = '/api/admin/documents'
const name = 'Città, formazione'
const nameHeader = 'x-nubbist-document-name'

function fixture(extraSchema = '') {
  const root = mkdtempSync(join(tmpdir(), 'nubbist-upload-'))
  const home = join(root, 'home.sqlite')
  const db = openHome(home)
  const token = seed(db)
  const path = join(root, 'source.sqlite')
  const source = openDatabase(path)
  source.exec(
    "CREATE TABLE courses(id INTEGER PRIMARY KEY, title TEXT); INSERT INTO courses VALUES(1,'Safety')",
  )
  if (extraSchema) source.exec(extraSchema)
  source.close()
  const bytes = readFileSync(path)
  const app = createServer(undefined, undefined, undefined, {
    home,
    snapshotMaxBytes: bytes.length,
  })
  onTestFinished(async () => {
    await app.close()
    db.close()
    rmSync(root, { recursive: true })
  })
  const headers = {
    host: 'example.test',
    origin: 'https://example.test',
    cookie: `__Host-nubbist=${token}`,
    'x-nubbist-user': 'a',
  }
  const post = (payload: Buffer | Readable = bytes, extra: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url,
      headers: {
        ...headers,
        'content-type': 'application/octet-stream',
        [nameHeader]: encodeURIComponent(name),
        ...extra,
      },
      payload,
    })
  const get = async (url: string) => (await app.inject({ url, headers })).json()
  function clean() {
    expect(db.all('SELECT * FROM documents')).toEqual([])
    expect(db.all('SELECT * FROM admin_audit')).toEqual([])
    expect(readdirSync(root).filter((file) => file.startsWith('.'))).toEqual([])
    if (readdirSync(root).includes('documents'))
      expect(readdirSync(join(root, 'documents'))).toEqual([])
  }
  return { db, root, path, bytes, post, get, clean }
}

test.each([
  ['_nubbist_packages', '{"name":"example"}'],
  ['_NuBbIsT_PaCkAgEs', 'invalid JSON'],
])(
  'rejects embedded %s before registration regardless of manifest content',
  async (table, manifest) => {
    const f = fixture(`CREATE TABLE ${table}(manifest TEXT, asset BLOB);
    INSERT INTO ${table} VALUES('${manifest}', X'0001')`)
    const response = await f.post()
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: 'reserved_name' })
    f.clean()
  },
)

test('an exact-limit snapshot creates one protected pending copy, report and audit without admission', async () => {
  const f = fixture()
  const response = await f.post()
  expect(response.statusCode).toBe(201)
  const { id } = response.json()
  expect(response.json()).toEqual({ id: expect.any(String) })
  expect(await f.get(url)).toEqual([
    expect.objectContaining({ id, name, state: 'pending_review', registeredBy: 'a' }),
  ])
  expect(await f.get(`${url}/${id}/report`)).toMatchObject({ sources: [{ name: 'courses' }] })
  expect(await f.get(`${url}/${id}/grants`)).toEqual([])
  expect(await f.get('/api/documents')).toEqual([])
  expect(f.db.all('SELECT actor_id,action,target_id FROM admin_audit')).toEqual([
    { actor_id: 'a', action: 'document.import', target_id: id },
  ])
  expect(readFileSync(f.path)).toEqual(f.bytes)
  expect(readdirSync(join(f.root, 'documents'))).toEqual([`${id}.sqlite`])
  const copy = openManagedDocument(f.root, id)
  try {
    expect(copy.query('SELECT * FROM courses')).toEqual([{ id: 1n, title: 'Safety' }])
    expect(() => copy.query('SELECT * FROM _nubbist_settings')).toThrow()
  } finally {
    copy.close()
  }
})

test('Origin, live owner and account checks precede even declared size rejection', async () => {
  const f = fixture()
  const large = Buffer.alloc(f.bytes.length + 1)
  expect((await f.post(large, { origin: 'https://other.test' })).json()).toEqual({
    error: 'forbidden',
  })
  expect((await f.post(large, { cookie: '' })).statusCode).toBe(401)
  expect((await f.post(large, { cookie: `__Host-nubbist=${session(f.db, 'b')}` })).statusCode).toBe(
    403,
  )
  expect((await f.post(large, { 'x-nubbist-user': 'b' })).statusCode).toBe(409)
  for (const body of [large, Readable.from([f.bytes, Buffer.alloc(1)])]) {
    const response = await f.post(body)
    expect(response.statusCode).toBe(413)
    expect(response.json()).toEqual({ error: 'snapshot_too_large' })
  }
  f.clean()
})

test('a stream failure or session revocation during transfer prevents registration', async () => {
  const f = fixture()
  async function* interrupted() {
    yield f.bytes
    throw new Error('private details')
  }
  await expect(f.post(Readable.from(interrupted()))).rejects.toThrow('private details')
  const failed = await f.post(f.bytes.subarray(0, 100), {
    'content-length': String(f.bytes.length),
  })
  expect(failed.statusCode).toBe(400)
  expect(failed.json()).toEqual({ error: 'invalid_request' })
  async function* revoked() {
    yield f.bytes.subarray(0, 100)
    f.db.exec('DELETE FROM sessions')
    yield f.bytes.subarray(100)
  }
  expect((await f.post(Readable.from(revoked()))).statusCode).toBe(401)
  f.clean()
})

test('rejects invalid names, encodings, media types and malformed snapshots without echoing input', async () => {
  const f = fixture()
  for (const encoded of ['%ZZ', '..%2Fsecret', '']) {
    expect((await f.post(f.bytes, { [nameHeader]: encoded })).json()).toEqual({
      error: 'invalid_document_name',
    })
  }
  expect((await f.post(f.bytes, { 'content-type': 'application/json' })).statusCode).toBe(415)
  expect((await f.post(f.bytes, { 'content-encoding': 'gzip' })).statusCode).toBe(415)
  expect((await f.post(Buffer.alloc(0))).json()).toEqual({ error: 'snapshot_empty' })
  expect((await f.post(Buffer.from('private details'))).json()).toEqual({
    error: 'snapshot_invalid',
  })
  f.clean()
})

test('audit failure rolls back publication and hides database errors', async () => {
  const f = fixture()
  f.db.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON admin_audit BEGIN SELECT RAISE(ABORT,'private details'); END",
  )
  const response = await f.post()
  expect(response.statusCode).toBe(500)
  expect(response.json()).toEqual({ error: 'registration_failed' })
  f.clean()
})

test('pending cleanup preserves the committed versus failed outcome', async () => {
  const f = fixture()
  const original = importer.importDocument
  const spy = vi
    .spyOn(importer, 'importDocument')
    .mockImplementation((...args) => ({ ...original(...args), cleanupPending: true }))
  try {
    const failed = await f.post(Buffer.alloc(0))
    expect(failed.statusCode).toBe(400)
    expect(failed.json()).toEqual({ error: 'snapshot_empty', cleanupPending: true })
    const committed = await f.post()
    expect(committed.statusCode).toBe(201)
    expect(committed.json()).toEqual({ id: expect.any(String), cleanupPending: true })
  } finally {
    spy.mockRestore()
  }
})
