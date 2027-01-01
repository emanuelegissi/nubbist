import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { allows } from '../src/access.js'
import { compareSchema } from '../src/comparison.js'
import { openHome } from '../src/home.js'
import { inspectSchema, type SchemaReport } from '../src/inspection.js'
import { stageSnapshot } from '../src/snapshots.js'
import { openDatabase } from '../src/sqlite.js'
import { seed } from './owner.js'

function stage(sql: string) {
  const instanceDirectory = mkdtempSync(join(tmpdir(), 'nubbist-inspect-'))
  const home = openHome(':memory:')
  onTestFinished(() => {
    home.close()
    rmSync(instanceDirectory, { recursive: true })
  })
  const path = join(instanceDirectory, 'fixture.sqlite')
  const db = openDatabase(path)
  try {
    db.exec(sql)
    db.exec('PRAGMA application_id=4567; PRAGMA user_version=91')
  } finally {
    db.close()
  }
  const bytes = readFileSync(path)
  const snapshot = stageSnapshot(home, seed(home), bytes, { instanceDirectory })
  if (!snapshot.ok) throw new Error(snapshot.code)
  return { snapshot, bytes }
}

function source(report: SchemaReport, name: string) {
  const found = report.sources.find((item) => item.name === name)
  if (!found) throw new Error('Missing source')
  return found
}

test('training inspection is deterministic, read-only and restricted to a live staged result', () => {
  const { snapshot, bytes } = stage(
    readFileSync(new URL('../../../examples/training/schema.sql', import.meta.url), 'utf8'),
  )
  const report = inspectSchema(snapshot)
  expect(report.sources.map((s) => s.name)).toEqual([
    'courses',
    'department_managers',
    'departments',
    'employees',
    'enrolments',
  ])
  expect(report.sources.every((s) => s.compatibility === 'potentially_editable')).toBe(true)
  const enrolments = source(report, 'enrolments')
  expect(enrolments.primaryKey).toEqual(['course_id', 'employee_id'])
  expect(enrolments.columns.map((c) => c.writable)).toEqual([false, false, true])
  expect(enrolments.foreignKeys.map((k) => k.table).sort()).toEqual(['courses', 'employees'])
  expect(enrolments.sql).toContain('CHECK (minutes > 0)')
  expect(enrolments.diagnostics).toEqual([])
  expect(JSON.stringify(inspectSchema(snapshot))).toBe(JSON.stringify(report))
  expect(readFileSync(snapshot.path).equals(bytes)).toBe(true)
  const db = openDatabase(snapshot.path, 'snapshot')
  try {
    expect(db.get('PRAGMA application_id')?.application_id).toBe(4567n)
    expect(db.get('PRAGMA user_version')?.user_version).toBe(91n)
  } finally {
    db.close()
  }
  expect(() => inspectSchema({ ...snapshot })).toThrow('snapshot_unavailable')
  snapshot.dispose()
  expect(() => inspectSchema(snapshot)).toThrow('snapshot_unavailable')
})

test('only declared non-null supported keys qualify, in declaration order', () => {
  const report = inspectSchema(
    stage(`
  CREATE TABLE normal(code TEXT NOT NULL PRIMARY KEY, label TEXT DEFAULT 'ok');
  CREATE TABLE alias(id INTEGER PRIMARY KEY, label TEXT);
  CREATE TABLE reversed(id INTEGER PRIMARY KEY DESC);
  CREATE TABLE nullable(id TEXT PRIMARY KEY);
  CREATE TABLE pair(a INT NOT NULL,b TEXT,PRIMARY KEY(b,a));
  CREATE TABLE compact(a INT,b TEXT,PRIMARY KEY(b,a)) WITHOUT ROWID;
  CREATE TABLE enforced(a INT,b TEXT,PRIMARY KEY(b,a)) STRICT;
  CREATE TABLE binary(id BLOB NOT NULL PRIMARY KEY);
  CREATE TABLE no_key(rowid INTEGER NOT NULL UNIQUE);
  CREATE VIEW summary AS SELECT id FROM alias;
 `).snapshot,
  )
  expect(source(report, 'normal').compatibility).toBe('potentially_editable')
  expect(source(report, 'normal').columns[1]).toMatchObject({ defaultSql: "'ok'", nullable: true })
  expect(source(report, 'alias').columns[0]).toMatchObject({ nullable: false, writable: false })
  for (const name of ['nullable', 'reversed', 'pair']) {
    expect(source(report, name).compatibility).toBe('read_only')
    expect(source(report, name).diagnostics).toContainEqual({ code: 'nullable_primary_key' })
  }
  for (const name of ['compact', 'enforced']) {
    expect(source(report, name)).toMatchObject({
      compatibility: 'potentially_editable',
      primaryKey: ['b', 'a'],
      strict: name === 'enforced',
      withoutRowid: name === 'compact',
    })
  }
  expect(source(report, 'binary').compatibility).toBe('requires_mapping')
  expect(source(report, 'no_key')).toMatchObject({
    primaryKey: [],
    compatibility: 'read_only',
    diagnostics: [{ code: 'missing_primary_key' }],
  })
  expect(source(report, 'summary')).toMatchObject({ kind: 'view', compatibility: 'read_only' })
})

test('affinity precedence, untyped columns and STRICT ANY require no data conversion', () => {
  const report = inspectSchema(
    stage(`
  CREATE TABLE loose(id INTEGER PRIMARY KEY, a CHARINT, b VARCHAR(80), c BLOB, d DOUBLE PRECISION, e DECIMAL(8,2), f ANY, g);
  CREATE TABLE fixed(id INTEGER PRIMARY KEY, value ANY) STRICT;
 `).snapshot,
  )
  const loose = source(report, 'loose')
  expect(loose.columns.map((c) => c.affinity)).toEqual([
    'INTEGER',
    'INTEGER',
    'TEXT',
    'BLOB',
    'REAL',
    'NUMERIC',
    'NUMERIC',
    'BLOB',
  ])
  expect(loose.columns[2].declaredType).toBe('VARCHAR(80)')
  expect(loose.compatibility).toBe('requires_mapping')
  expect(loose.diagnostics).toEqual([{ code: 'untyped_column', column: 'g' }])
  const fixed = source(report, 'fixed')
  expect(fixed.columns[1]).toMatchObject({
    affinity: 'NONE',
    requiresMapping: true,
    writable: false,
  })
  expect(fixed.diagnostics).toEqual([{ code: 'strict_any', column: 'value' }])
  expect(fixed.compatibility).toBe('requires_mapping')
})

test('generated, virtual, hidden and shadow columns cannot become normal write targets', () => {
  const report = inspectSchema(
    stage(`
  CREATE TABLE base(id INTEGER PRIMARY KEY, a TEXT, b TEXT AS (upper(a)) VIRTUAL, c INTEGER AS (length(a)) STORED);
  CREATE VIRTUAL TABLE search USING fts5(title);
 `).snapshot,
  )
  const base = source(report, 'base')
  expect(base.columns.map((c) => [c.generated, c.writable])).toEqual([
    [null, false],
    [null, true],
    ['virtual', false],
    ['stored', false],
  ])
  const search = source(report, 'search')
  expect(search.compatibility).toBe('unsupported')
  expect(search.columns.map((c) => c.name)).toEqual(['title'])
  expect(search.hiddenColumns.map((c) => c.name)).toEqual(['search', 'rank'])
  expect(search.hiddenColumns.every((c) => !c.writable)).toBe(true)
  expect(source(report, 'search_data')).toMatchObject({
    kind: 'shadow',
    compatibility: 'unsupported',
  })
})

test('composite relationships resolve implicit parent keys, flag alternatives and side effects', () => {
  const report = inspectSchema(
    stage(`
  CREATE TABLE parent(a INT,b TEXT,PRIMARY KEY(b,a)) WITHOUT ROWID;
  CREATE TABLE child(id INTEGER PRIMARY KEY, x TEXT,y INT, other TEXT,
   FOREIGN KEY(x,y) REFERENCES Parent ON UPDATE CASCADE ON DELETE SET NULL,
   FOREIGN KEY(other,y) REFERENCES parent(b,a) ON DELETE RESTRICT);
  CREATE TRIGGER observe AFTER INSERT ON CHILD BEGIN SELECT 1; END;
 `).snapshot,
  )
  const child = source(report, 'child')
  expect(child.foreignKeys).toHaveLength(2)
  const cascade = child.foreignKeys.find((k) => k.onUpdate === 'CASCADE')
  expect(cascade).toMatchObject({
    onDelete: 'SET NULL',
    columns: [
      { from: 'x', to: 'b' },
      { from: 'y', to: 'a' },
    ],
  })
  expect(child.diagnostics).toContainEqual({
    code: 'referential_action_review',
    foreignKey: cascade?.id,
  })
  expect(child.diagnostics.filter((d) => d.code === 'ambiguous_relationship')).toHaveLength(2)
  expect(child.triggers[0]?.sql).toContain('AFTER INSERT')
  expect(child.diagnostics).toContainEqual({ code: 'trigger_review', trigger: 'observe' })
})

test('quoted identifiers, unique constraints, expressions and partial indexes retain exact metadata', () => {
  const report = inspectSchema(
    stage(`
  CREATE TABLE "O'Brien ""T""; Ω"("select" TEXT NOT NULL UNIQUE,"a'b" TEXT);
  CREATE UNIQUE INDEX "idx 'one'" ON "O'Brien ""T""; Ω"("a'b" COLLATE NOCASE DESC,lower("select")) WHERE "a'b" IS NOT NULL;
 `).snapshot,
  )
  const table = source(report, `O'Brien "T"; Ω`)
  expect(table.compatibility).toBe('read_only')
  expect(table.indexes.find((i) => i.origin === 'unique_constraint')).toMatchObject({
    unique: true,
    partial: false,
  })
  const partial = table.indexes.find((i) => i.partial)
  expect(partial).toMatchObject({ unique: true, origin: 'index', name: "idx 'one'" })
  expect(partial?.sql).toContain('WHERE')
  expect(partial?.terms).toMatchObject([
    { kind: 'column', column: "a'b", descending: true, collation: 'NOCASE', key: true },
    { kind: 'expression', column: null, key: true },
    { kind: 'rowid', key: false },
  ])
})

test('reserved names on any business object block compatibility, regardless of case', () => {
  const report = inspectSchema(
    stage(`
  CREATE TABLE _NuBBist_settings(id INTEGER PRIMARY KEY);
  CREATE TABLE items(id INTEGER PRIMARY KEY,_nubbist_tag TEXT);
  CREATE INDEX _NUBBIST_idx ON items(id);
  CREATE TRIGGER _nubbist_hook AFTER INSERT ON items BEGIN SELECT 1; END;
  CREATE VIEW _nubbist_view AS SELECT id FROM items;
 `).snapshot,
  )
  expect(report.sources.every((s) => s.compatibility === 'unsupported')).toBe(true)
  expect(
    report.sources
      .flatMap((s) => s.diagnostics)
      .filter((d) => d.code === 'reserved_name')
      .map((d) => d.kind)
      .sort(),
  ).toEqual(['column', 'index', 'table', 'trigger', 'view'])
})

test('unresolved view columns and missing relationship targets produce diagnostics', () => {
  const report = inspectSchema(
    stage(`
  CREATE VIEW broken AS SELECT x FROM missing;
  CREATE TABLE child(id INTEGER PRIMARY KEY, ref INTEGER REFERENCES missing);
 `).snapshot,
  )
  expect(source(report, 'broken')).toMatchObject({ compatibility: 'unsupported', columns: [] })
  expect(source(report, 'broken').diagnostics).toContainEqual({ code: 'columns_unavailable' })
  expect(source(report, 'child').diagnostics).toContainEqual({
    code: 'ambiguous_relationship',
    foreignKey: 0,
  })
})

const titleBinding = {
  fieldId: 'f1',
  source: 'courses',
  column: 'title',
  mapping: { codec: 'text' },
}
function inspect(sql: string) {
  const { snapshot } = stage(sql)
  try {
    return inspectSchema(snapshot)
  } finally {
    snapshot.dispose()
  }
}
const courses = 'CREATE TABLE courses(id INTEGER PRIMARY KEY, title TEXT NOT NULL, notes TEXT);'

test('only approved stable IDs survive identical reports including a JSON reload', () => {
  const before = inspect(courses)
  const after = inspect(`${courses}INSERT INTO courses VALUES(1,'Safety','private')`)
  const report = compareSchema(
    JSON.parse(JSON.stringify(before)),
    after,
    [titleBinding],
    [titleBinding, { ...titleBinding, fieldId: 'new' }],
  )
  expect(report).toEqual({
    changes: [],
    fields: [
      { fieldId: 'f1', status: 'unchanged' },
      { fieldId: 'new', status: 'unapproved' },
    ],
    retained: ['f1'],
    removedFields: [],
  })
  expect(compareSchema(before, after, [], [titleBinding]).retained).toEqual([])
})

test('new columns stay private, removed columns break bindings and renames never inherit access', () => {
  const before = inspect(courses)
  const after = inspect(
    `${courses}ALTER TABLE courses RENAME COLUMN title TO label; ALTER TABLE courses ADD COLUMN secret TEXT`,
  )
  const result = compareSchema(
    before,
    after,
    [titleBinding],
    [titleBinding, { ...titleBinding, fieldId: 'f2', column: 'secret' }],
  )
  expect(result.changes).toEqual([
    {
      source: 'courses',
      kind: 'changed',
      added: ['label', 'secret'],
      removed: ['title'],
      modified: [],
    },
  ])
  expect(result.fields.map((f) => f.status)).toEqual(['missing', 'unapproved'])
  expect(result.retained).toEqual([])
  expect(
    compareSchema(before, after, [titleBinding], [{ ...titleBinding, column: 'label' }]).fields[0]
      .status,
  ).toBe('remapped')
})

test('binding changes require fresh approval even when physical definitions match', () => {
  const schema = inspect(`${courses}CREATE TABLE other(title TEXT)`)
  const original = { ...titleBinding, mapping: { codec: 'scaledInteger', scale: 2, unit: 'EUR' } }
  for (const change of [
    { source: 'other' },
    { column: 'notes' },
    { mapping: { codec: 'text' } },
    { mapping: { ...original.mapping, scale: 3 } },
    { mapping: { ...original.mapping, unit: 'USD' } },
  ]) {
    const result = compareSchema(schema, schema, [original], [{ ...original, ...change }])
    expect(result.fields[0].status).toBe('remapped')
    expect(result.retained).toEqual([])
  }
  expect(compareSchema(schema, schema, [original], []).removedFields).toEqual(['f1'])
  for (const pair of [
    [[original, original], [original]],
    [[original], [original, original]],
  ] as const)
    expect(() => compareSchema(schema, schema, pair[0], pair[1])).toThrow('invalid_binding')
})

test('type, key, trigger and same-shape SQL changes require review', () => {
  const before = inspect(courses)
  for (const sql of [
    courses.replace('title TEXT', 'title INTEGER'),
    courses.replace('PRIMARY KEY', 'NOT NULL'),
    `${courses}CREATE TRIGGER t AFTER INSERT ON courses BEGIN SELECT 1; END`,
    courses.replace('notes TEXT', 'notes TEXT CHECK(length(notes)<20)'),
  ]) {
    const result = compareSchema(before, inspect(sql), [titleBinding], [titleBinding])
    expect(result.retained).toEqual([])
    expect(result.fields[0].status).toBe('review')
    expect(result.changes[0].source).toBe('courses')
  }
  expect(
    compareSchema(before, inspect(courses.replace('title TEXT', 'title INTEGER')), [], [])
      .changes[0].modified,
  ).toContain('title')
})

test('source replacement and changes below views cannot silently transfer approvals', () => {
  const view = 'CREATE VIEW course_names AS SELECT title FROM courses;'
  const before = inspect(courses + view)
  const field = { ...titleBinding, fieldId: 'v1', source: 'course_names' }
  const after = inspect(`${courses + view}CREATE TABLE extra(id INTEGER)`)
  const result = compareSchema(before, after, [titleBinding, field], [titleBinding, field])
  expect(result.retained).toEqual(['f1'])
  expect(result.changes[0].kind).toBe('added')
  expect(compareSchema(after, before, [], []).changes[0].kind).toBe('removed')
  const swapped = inspect(
    `${courses}CREATE VIEW course_names AS SELECT notes AS title FROM courses`,
  )
  expect(compareSchema(before, swapped, [field], [field]).retained).toEqual([])
  const replacement = inspect(
    'CREATE TABLE other(title TEXT); CREATE VIEW courses AS SELECT title FROM other',
  )
  expect(compareSchema(before, replacement, [titleBinding], [titleBinding]).retained).toEqual([])
})

test('ambiguous reports fail closed and reserved sources never retain approval', () => {
  const report = inspect('CREATE TABLE courses(title TEXT, _nubbist_internal TEXT)')
  expect(compareSchema(report, report, [titleBinding], [titleBinding]).fields[0].status).toBe(
    'unsupported',
  )
  const duplicate = { sources: [...report.sources, ...report.sources] }
  expect(() => compareSchema(report, duplicate, [], [])).toThrow('ambiguous_schema')
})

test('entity field access follows retained bindings through remapping and explicit review', () => {
  const report = inspect(courses)
  const notes = { ...titleBinding, column: 'notes' }
  const target = {
    documentId: 'training',
    resource: { type: 'entity', id: 'courses' },
    operation: 'read',
  } as const
  function readable(approved: (typeof titleBinding)[], current: typeof titleBinding) {
    const { retained } = compareSchema(report, report, approved, [current])
    return allows(
      'alice',
      new Set(),
      { ...target, resource: { type: 'field', entityId: target.resource.id, id: current.fieldId } },
      [
        {
          ...target,
          subject: { type: 'authenticated' },
          effect: 'allow',
          approvedFieldIds: retained,
        },
      ],
    )
  }
  expect(readable([titleBinding], titleBinding)).toBe(true)
  expect(readable([titleBinding], { ...notes, fieldId: 'new' })).toBe(false)
  expect(readable([titleBinding], notes)).toBe(false)
  expect(readable([notes], notes)).toBe(true)
})
