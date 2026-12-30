import { randomUUID } from 'node:crypto'
import {
  existsSync,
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
import { openHome } from '../src/home.js'
import { managedDocumentPath } from '../src/registry.js'
import { revokeSession } from '../src/sessions.js'
import { cleanupAbandonedSnapshots, stageSnapshot } from '../src/snapshots.js'
import * as sqlite from '../src/sqlite.js'
import { seed, session } from './owner.js'

const schema = readFileSync(
  new URL('../../../examples/training/schema.sql', import.meta.url),
  'utf8',
)

function fixture(extra = '') {
  const root = mkdtempSync(join(tmpdir(), 'nubbist-snapshot-'))
  const instanceDirectory = join(root, 'instance')
  mkdirSync(instanceDirectory)
  const home = openHome(':memory:')
  onTestFinished(() => {
    home.close()
    rmSync(root, { recursive: true })
  })
  const token = seed(home)
  const source = join(root, 'training.sqlite')
  const db = sqlite.openDatabase(source)
  try {
    db.exec(schema)
    db.exec(`PRAGMA application_id = 123456;
    PRAGMA user_version = 78;
    INSERT INTO departments VALUES (1,'Safety');
    INSERT INTO employees VALUES (11,1,'Ada',NULL);
    INSERT INTO courses VALUES (101,1,'Training','2027-01-12','2027-01-12');
    INSERT INTO enrolments VALUES (101,11,480);`)
    if (extra) db.exec(extra)
  } finally {
    db.close()
  }
  const bytes = readFileSync(source)
  const stage = (input: Uint8Array = bytes, maxBytes?: number) =>
    stageSnapshot(home, token, input, { instanceDirectory, maxBytes })
  return { source, home, token, bytes, instanceDirectory, stage }
}

test('standalone training snapshot preserves source bytes, business schema and version markers', () => {
  const { stage, home, bytes, source, instanceDirectory } = fixture()
  const result = stage(bytes, bytes.length)
  if (!result.ok) throw new Error(result.code)
  try {
    expect(result).toMatchObject({ applicationId: 123456n, userVersion: 78n })
    expect(dirname(dirname(result.path))).toBe(instanceDirectory)
    expect(statSync(dirname(result.path)).mode & 0o777).toBe(0o700)
    expect(statSync(result.path).mode & 0o777).toBe(0o600)
    expect(readFileSync(result.path).equals(bytes)).toBe(true)
    const staged = sqlite.openDatabase(result.path, 'snapshot')
    try {
      expect(staged.get('PRAGMA trusted_schema')?.trusted_schema).toBe(0n)
      expect(() => staged.exec('DELETE FROM enrolments')).toThrow(/readonly/)
      expect(() => staged.get("SELECT load_extension('missing')")).toThrow(
        /authorized|no such function/,
      )
      expect(staged.get('SELECT minutes FROM enrolments')?.minutes).toBe(480n)
      expect(
        staged
          .all("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name")
          .map((r) => r.name),
      ).toEqual(['courses', 'department_managers', 'departments', 'employees', 'enrolments'])
    } finally {
      staged.close()
    }
    expect(home.all('SELECT * FROM documents')).toEqual([])
    expect(home.all('SELECT * FROM admin_audit')).toEqual([])
  } finally {
    result.dispose()
  }
  expect(readFileSync(source).equals(bytes)).toBe(true)
  expect(readdirSync(instanceDirectory)).toEqual([])
})

test('empty, malformed, truncated and oversized snapshots return stable codes without residue', () => {
  const { stage, bytes, instanceDirectory } = fixture()
  expect(stage(Buffer.alloc(0))).toEqual({ ok: false, code: 'snapshot_empty' })
  expect(stage(bytes, bytes.length - 1)).toEqual({ ok: false, code: 'snapshot_too_large' })
  expect(() => stage(bytes, NaN)).toThrow(RangeError)
  const pageSize = bytes.readUInt16BE(16)
  for (const bad of [
    Buffer.from('not SQLite'),
    Buffer.alloc(4096),
    bytes.subarray(0, -1),
    bytes.subarray(0, -pageSize),
    Buffer.concat([bytes, Buffer.from('extra')]),
  ]) {
    expect(stage(bad)).toEqual({ ok: false, code: 'snapshot_invalid' })
    expect(readdirSync(instanceDirectory)).toEqual([])
  }
})

test.each([
  [
    "PRAGMA foreign_keys=OFF; INSERT INTO employees VALUES (22,2,'Bob',NULL)",
    'snapshot_foreign_key_failed',
  ],
  ['', 'snapshot_integrity_failed'],
])('a failed check closes and removes the private copy (%s, %s)', (extra, code) => {
  const { stage, instanceDirectory, source, bytes } = fixture(extra)
  const input = Buffer.from(bytes)
  // Corrupt the training image's empty freelist count without changing its size.
  if (code === 'snapshot_integrity_failed') input.writeUInt32BE(1, 36)
  const open = sqlite.openDatabase
  const close = vi.fn()
  const spy = vi.spyOn(sqlite, 'openDatabase').mockImplementation((path, mode) => {
    const db = open(path, mode)
    return {
      ...db,
      close() {
        close()
        db.close()
      },
    }
  })
  try {
    expect(stage(input)).toEqual({ ok: false, code })
    expect(spy).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(instanceDirectory),
      'snapshot',
    )
    expect(close).toHaveBeenCalledOnce()
  } finally {
    spy.mockRestore()
  }
  expect(readdirSync(instanceDirectory)).toEqual([])
  expect(readFileSync(source).equals(bytes)).toBe(true)
})

test('staging checks active ownership before storage and again before handoff', () => {
  const { home, token, bytes, instanceDirectory, stage } = fixture()
  expect(stageSnapshot(home, session(home, 'b'), bytes, { instanceDirectory })).toEqual({
    ok: false,
    code: 'owner_required',
  })
  expect(stageSnapshot(home, '', bytes, { instanceDirectory })).toEqual({
    ok: false,
    code: 'authentication_failed',
  })
  const open = sqlite.openDatabase
  const spy = vi.spyOn(sqlite, 'openDatabase').mockImplementationOnce((path, mode) => {
    revokeSession(home, token)
    return open(path, mode)
  })
  try {
    expect(stage()).toEqual({ ok: false, code: 'authentication_failed' })
  } finally {
    spy.mockRestore()
  }
  expect(readdirSync(instanceDirectory)).toEqual([])
})

test('startup removes abandoned private copies and sidecars only, preserving managed files', () => {
  const { stage, instanceDirectory } = fixture()
  const managed = join(instanceDirectory, managedDocumentPath(randomUUID()))
  mkdirSync(dirname(managed))
  writeFileSync(managed, 'existing')
  const unrelated = join(instanceDirectory, `.snapshot-${randomUUID()}`)
  mkdirSync(unrelated)
  writeFileSync(join(unrelated, 'keep'), 'unrelated')
  const first = stage()
  const second = stage()
  if (!first.ok || !second.ok) throw new Error('Expected successful staging')
  expect(first.path).not.toBe(second.path)
  first.dispose()
  expect(existsSync(second.path)).toBe(true)
  writeFileSync(`${second.path}-wal`, 'sidecar')
  cleanupAbandonedSnapshots(instanceDirectory)
  expect(existsSync(dirname(second.path))).toBe(false)
  expect(readFileSync(managed, 'utf8')).toBe('existing')
  expect(readFileSync(join(unrelated, 'keep'), 'utf8')).toBe('unrelated')
})

test('storage failure returns a stable code without disclosing paths or modifying the source', () => {
  const { home, token, source, bytes } = fixture()
  expect(stageSnapshot(home, token, bytes, { instanceDirectory: source })).toEqual({
    ok: false,
    code: 'snapshot_storage_failed',
  })
  expect(readFileSync(source).equals(bytes)).toBe(true)
})
