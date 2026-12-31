import { randomUUID } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import * as document from '../src/document.js'
import { migrateHome, migrations, openHome } from '../src/home.js'
import { importDocument, recoverDocumentImports } from '../src/import.js'
import { documentRegistry, managedDocumentPath } from '../src/registry.js'
import { createServer } from '../src/server.js'
import { openDatabase } from '../src/sqlite.js'
import { seed, session } from './owner.js'

const training =
  readFileSync(new URL('../../../examples/training/schema.sql', import.meta.url), 'utf8') +
  `
 INSERT INTO departments VALUES (1,'Safety');
 INSERT INTO employees VALUES (11,1,'Ada',NULL);
 INSERT INTO courses VALUES (101,1,'Training','2027-01-12','2027-01-12');
 INSERT INTO enrolments VALUES (101,11,480);
`

function fixture(sql = training) {
  const root = mkdtempSync(join(tmpdir(), 'nubbist-import-'))
  const homePath = join(root, 'home.sqlite')
  const source = join(root, 'original.sqlite')
  const home = openHome(homePath)
  onTestFinished(() => {
    home.close()
    rmSync(root, { recursive: true })
  })
  const token = seed(home)
  const db = openDatabase(source)
  try {
    db.exec(sql)
    db.exec('PRAGMA application_id=4567; PRAGMA user_version=91')
  } finally {
    db.close()
  }
  const bytes = readFileSync(source)
  const run = (auth = token, name = 'Training') =>
    importDocument(home, auth, name, bytes, { instanceDirectory: root })
  const managed = (id: string) => join(root, managedDocumentPath(id))
  const registry = documentRegistry(home, token)
  const audit = () =>
    home.all('SELECT actor_id,action,target_id,member_id FROM admin_audit ORDER BY id')
  const leftovers = () =>
    readdirSync(root).filter((n) => n.startsWith('.snapshot-') || n.startsWith('.import-'))
  function empty() {
    expect(home.all('SELECT * FROM documents')).toEqual([])
    expect(audit()).toEqual([])
    expect(leftovers()).toEqual([])
    const directory = join(root, 'documents')
    if (existsSync(directory)) expect(readdirSync(directory)).toEqual([])
  }
  return {
    root,
    source,
    bytes,
    home,
    homePath,
    token,
    run,
    registry,
    managed,
    audit,
    empty,
    leftovers,
  }
}

// Compare closed synthetic fixture copies offline, outside the managed service.
function evidence(path: string) {
  const db = openDatabase(path, 'snapshot')
  try {
    return {
      ddl: db.all(
        "SELECT type,name,sql FROM sqlite_schema WHERE name <> '_nubbist_settings' ORDER BY name",
      ),
      rows: db.all('SELECT * FROM enrolments'),
      version: db.get('PRAGMA user_version'),
      app: db.get('PRAGMA application_id'),
    }
  } finally {
    db.close()
  }
}

test('training imports preserve the source, business DDL, records and SQLite markers', () => {
  const f = fixture()
  const result = f.run()
  if (!result.ok) throw new Error(result.code)
  const { id, report } = result
  expect(result.cleanupPending).toBeUndefined()
  expect(f.registry.get(id)).toMatchObject({
    name: 'Training',
    registeredBy: 'a',
    state: 'pending_review',
  })
  expect(report.sources).toHaveLength(5)
  expect(f.registry.report(id)).toEqual(report)
  expect(f.audit()).toEqual([
    { actor_id: 'a', action: 'document.import', target_id: id, member_id: null },
  ])
  expect(f.leftovers()).toEqual([])
  expect(statSync(f.managed(id)).mode & 0o777).toBe(0o600)
  const verify = join(f.root, 'evidence.sqlite')
  copyFileSync(f.managed(id), verify)
  expect(evidence(verify)).toEqual(evidence(f.source))
  expect(readFileSync(f.source).equals(f.bytes)).toBe(true)
  expect(() => documentRegistry(f.home, session(f.home, 'b')).report(id)).toThrow('owner_required')
})

test('identical schemas and names have independent managed files, reports and identities', () => {
  const f = fixture()
  const a = f.run()
  const b = f.run()
  if (!a.ok || !b.ok) throw new Error('Expected successful imports')
  expect(a.id).not.toBe(b.id)
  expect(statSync(f.managed(a.id)).ino).not.toBe(statSync(f.managed(b.id)).ino)
  expect(f.registry.list().map((r) => r.state)).toEqual(['pending_review', 'pending_review'])
  expect(f.registry.report(b.id)).toEqual(a.report)
  for (const id of [a.id, b.id]) document.openManagedDocument(f.root, id).close()
  expect(f.leftovers()).toEqual([])
})

test('read-only tables, views, untyped fields and STRICT ANY remain available for review', () => {
  const f = fixture(`
  CREATE TABLE logs(message TEXT);
  CREATE VIEW history AS SELECT message FROM logs;
  CREATE TABLE legacy(id INTEGER PRIMARY KEY,payload);
  CREATE TABLE flexible(id INTEGER PRIMARY KEY,payload ANY) STRICT;
 `)
  const result = f.run()
  if (!result.ok) throw new Error(result.code)
  const report = f.registry.report(result.id)
  expect(report?.sources.map((s) => [s.name, s.compatibility])).toEqual([
    ['flexible', 'requires_mapping'],
    ['history', 'read_only'],
    ['legacy', 'requires_mapping'],
    ['logs', 'read_only'],
  ])
  expect(report?.sources[0].diagnostics).toContainEqual({ code: 'strict_any', column: 'payload' })
})

test.each([
  ['CREATE TABLE _NuBBist_settings(data TEXT)', 'reserved_name'],
  ['CREATE TABLE x (_nubbist_private INTEGER)', 'reserved_name'],
  ['CREATE VIEW broken AS SELECT * FROM absent', 'incompatible_schema'],
  ['CREATE VIRTUAL TABLE search USING fts5(title)', 'incompatible_schema'],
])('incompatible imports leave no artifacts: %s', (sql, code) => {
  const f = fixture(sql)
  expect(f.run()).toEqual({ ok: false, code })
  f.empty()
})

test.each(['initialize', 'reopen'])('failed managed %s leaves no registration or files', (mode) => {
  const f = fixture()
  const original = document.openManagedDocument
  const spy = vi
    .spyOn(document, 'openManagedDocument')
    .mockImplementation((root, id, operation = 'reopen') => {
      if (operation === mode) throw new Error('synthetic failure')
      return original(root, id, operation)
    })
  try {
    expect(f.run()).toEqual({
      ok: false,
      code: mode === 'initialize' ? 'metadata_failed' : 'reopen_failed',
    })
  } finally {
    spy.mockRestore()
  }
  f.empty()
})

test.each(['documents', 'admin_audit'])(
  'a failed %s write rolls back the registry, report, audit and installation',
  (table) => {
    const f = fixture()
    f.home.exec(
      `CREATE TRIGGER reject BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic failure'); END`,
    )
    expect(f.run()).toEqual({ ok: false, code: 'registration_failed' })
    f.empty()
  },
)

test('authorization is checked before staging and again after metadata verification', () => {
  const f = fixture()
  expect(f.run('')).toEqual({ ok: false, code: 'authentication_failed' })
  expect(f.run(session(f.home, 'b'))).toEqual({ ok: false, code: 'owner_required' })
  expect(f.run(f.token, ' ')).toEqual({ ok: false, code: 'invalid_document_name' })
  f.empty()
  const original = document.openManagedDocument
  const spy = vi
    .spyOn(document, 'openManagedDocument')
    .mockImplementation((root, id, mode = 'reopen') => {
      if (mode === 'reopen')
        f.home.exec(
          "INSERT INTO memberships VALUES ('owner','b'); DELETE FROM memberships WHERE user_id='a'",
        )
      return original(root, id, mode)
    })
  try {
    expect(f.run()).toEqual({ ok: false, code: 'owner_required' })
  } finally {
    spy.mockRestore()
  }
  f.empty()
})

test('exclusive publication never replaces or removes an existing managed file', () => {
  const f = fixture()
  const original = document.openManagedDocument
  let existing = ''
  const spy = vi.spyOn(document, 'openManagedDocument').mockImplementationOnce((root, id, mode) => {
    existing = f.managed(id)
    writeFileSync(existing, 'unrelated', { flag: 'wx' })
    return original(root, id, mode)
  })
  try {
    expect(f.run()).toEqual({ ok: false, code: 'document_exists' })
  } finally {
    spy.mockRestore()
  }
  expect(readFileSync(existing, 'utf8')).toBe('unrelated')
  expect(f.leftovers()).toEqual([])
  expect(f.registry.list()).toEqual([])
  expect(f.audit()).toEqual([])
})

test('restart reconciles pre-commit and committed imports, leaving unrelated files intact', async () => {
  const f = fixture(`${training}
    CREATE TABLE events(value TEXT);
    INSERT INTO events VALUES ('initial');
    CREATE TRIGGER relay AFTER INSERT ON events BEGIN
      UPDATE departments SET name = new.value WHERE id = 1;
    END;
    CREATE TRIGGER inspect AFTER UPDATE ON departments BEGIN
      INSERT INTO events SELECT document_id FROM _nubbist_settings;
    END;
    CREATE TRIGGER corrupt AFTER DELETE ON events BEGIN
      UPDATE _nubbist_settings SET format_version = 2;
    END;
  `)
  const result = f.run()
  if (!result.ok) throw new Error(result.code)
  function work(id: string) {
    const path = join(f.root, `.import-${id}`, managedDocumentPath(id))
    mkdirSync(dirname(path), { recursive: true })
    return path
  }
  linkSync(f.managed(result.id), work(result.id))
  const interrupted = randomUUID()
  const copy = work(interrupted)
  copyFileSync(f.source, copy)
  document
    .openManagedDocument(join(f.root, `.import-${interrupted}`), interrupted, 'initialize')
    .close()
  linkSync(copy, f.managed(interrupted))
  const unrelated = randomUUID()
  writeFileSync(work(unrelated), 'unfinished')
  writeFileSync(f.managed(unrelated), 'different')
  const app = createServer(undefined, undefined, undefined, { home: f.homePath })
  try {
    await app.listen({ host: '127.0.0.1', port: 0 })
    expect(f.leftovers()).toEqual([])
    expect(existsSync(f.managed(interrupted))).toBe(false)
    expect(readFileSync(f.managed(unrelated), 'utf8')).toBe('different')
    const recovered = document.openManagedDocument(f.root, result.id)
    try {
      for (const sql of ["INSERT INTO events VALUES ('changed')", 'DELETE FROM events']) {
        expect(() =>
          recovered.write([{ sql: "UPDATE events SET value = 'rollback'" }, { sql }]),
        ).toThrow(expect.objectContaining({ errcode: 23 }))
        expect(recovered.query('SELECT value FROM events')).toEqual([{ value: 'initial' }])
        expect(recovered.query('SELECT name FROM departments ORDER BY id')).toEqual([
          { name: 'Safety' },
        ])
      }
    } finally {
      recovered.close()
    }
    recoverDocumentImports(f.home, f.root)
    expect(f.registry.list()).toHaveLength(1)
    expect(f.audit()).toHaveLength(1)
  } finally {
    await app.close()
  }
  const restarted = openHome(f.homePath)
  try {
    expect(documentRegistry(restarted, f.token).report(result.id)).toEqual(result.report)
    document.openManagedDocument(f.root, result.id).close()
  } finally {
    restarted.close()
  }
})

test('v5 registrations upgrade without gaining a report or changing state', () => {
  const db = openDatabase(':memory:')
  try {
    migrateHome(db, migrations.slice(0, 5))
    const token = seed(db)
    const id = randomUUID()
    db.run(
      "INSERT INTO documents(id,name,registered_at,registered_by) VALUES (?,'Legacy',1,'a')",
      id,
    )
    migrateHome(db, migrations)
    const registry = documentRegistry(db, token)
    expect(registry.get(id)?.state).toBe('pending_review')
    expect(registry.report(id)).toBeUndefined()
  } finally {
    db.close()
  }
})

test('cleanup after a committed import is retryable without registering twice', () => {
  const f = fixture()
  const get = f.home.get
  const spy = vi.spyOn(f.home, 'get').mockImplementation((sql, ...values) => {
    if (sql.includes('FROM documents') && f.audit().length) throw new Error('temporary I/O error')
    return get(sql, ...values)
  })
  try {
    const result = f.run()
    if (!result.ok) throw new Error(result.code)
    expect(result.cleanupPending).toBe(true)
    expect(f.leftovers()).toEqual([`.import-${result.id}`])
  } finally {
    spy.mockRestore()
  }
  recoverDocumentImports(f.home, f.root)
  expect(f.leftovers()).toEqual([])
  expect(f.registry.list()).toHaveLength(1)
  expect(f.audit()).toHaveLength(1)
  document.openManagedDocument(f.root, f.registry.list()[0].id).close()
})

test('recovery leaves unexpected directories and unrelated managed files alone', () => {
  const f = fixture()
  const id = randomUUID()
  const nested = join(f.root, `.import-${id}`, managedDocumentPath(id))
  mkdirSync(nested, { recursive: true })
  writeFileSync(join(nested, 'keep'), 'untouched')
  mkdirSync(dirname(f.managed(id)))
  writeFileSync(f.managed(id), 'independent')
  expect(() => recoverDocumentImports(f.home, f.root)).toThrow('import_cleanup_incomplete')
  expect(readFileSync(join(nested, 'keep'), 'utf8')).toBe('untouched')
  expect(readFileSync(f.managed(id), 'utf8')).toBe('independent')
})
