import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { constants, openDatabase } from '../src/sqlite.js'

const schema = readFileSync(
  new URL('../../../examples/training/schema.sql', import.meta.url),
  'utf8',
)
const addCourse = `
  INSERT INTO courses VALUES (1, 1, 'Training course', '2027-01-12', '2027-01-12');
`
const enrol = 'INSERT INTO enrolments VALUES (1, ?, 510)'
let db: ReturnType<typeof openDatabase>

beforeEach(() => {
  db = openDatabase(':memory:')
  db.exec(schema)
  db.exec(`
    INSERT INTO departments VALUES (1, 'Training');
    INSERT INTO employees VALUES (1, 1, 'Sample employee', NULL);
  `)
})

afterEach(() => db.close())

test('each connection enforces foreign keys', () => {
  expect(db.get('PRAGMA foreign_keys')?.foreign_keys).toBe(1n)
})

test('a valid enrolment commits 510 minutes', () => {
  db.transaction(() => {
    db.exec(addCourse)
    db.run(enrol, 1n)
  })
  expect(db.get('SELECT minutes FROM enrolments')?.minutes).toBe(510n)
})

test.each([false, true])(
  'a missing employee rolls back the entire course (deferred = %s)',
  (deferred) => {
    let finishedWrites = false
    expect(() =>
      db.transaction(() => {
        if (deferred) db.exec('PRAGMA defer_foreign_keys = ON')
        db.exec(addCourse)
        db.run(enrol, 1n)
        db.run(enrol, 999n)
        finishedWrites = true
      }),
    ).toThrowError(expect.objectContaining({ errcode: 787 }))

    expect(finishedWrites).toBe(deferred)
    expect(db.get('SELECT count(*) AS n FROM courses')?.n).toBe(0n)
    expect(db.get('SELECT count(*) AS n FROM enrolments')?.n).toBe(0n)
    db.transaction(() => {
      db.exec(addCourse)
      db.run(enrol, 1n)
    })
    expect(db.get('SELECT minutes FROM enrolments')?.minutes).toBe(510n)
  },
)

test.each([
  ["INSERT INTO departments VALUES (2, 'Training')", 2067],
  ["INSERT INTO departments VALUES (1, 'Another')", 1555],
  ['INSERT INTO departments VALUES (2, NULL)', 1299],
  ["INSERT INTO courses VALUES (1, 1, '', '2027-01-12', '2027-01-12')", 275],
] as const)('preserves the extended constraint code for %s', (sql, errcode) => {
  expect(() => db.run(sql)).toThrowError(expect.objectContaining({ errcode }))
})

test.each([-(2n ** 63n), 2n ** 53n + 1n, 2n ** 63n - 1n])('round trips signed key %s', (id) => {
  const result = db.run('INSERT INTO departments VALUES (?, ?)', id, 'Other')
  expect(result.lastInsertRowid).toBe(id)
  expect(db.get('SELECT id FROM departments WHERE id = ?', id)?.id).toBe(id)
})

test('rejects unsafe numeric bindings and integers outside the signed range', () => {
  expect(() => db.get('SELECT ?', 2 ** 53)).toThrow(RangeError)
  expect(() => db.get('SELECT ?', 2n ** 63n)).toThrow()
  expect(() => db.get('SELECT ?', -(2n ** 63n) - 1n)).toThrow()
})

test('the authorizer can deny metadata reads from views and writes from triggers', () => {
  db.exec(`
    CREATE TABLE _nubbist_settings (value TEXT);
    INSERT INTO _nubbist_settings VALUES ('original');
    CREATE VIEW exposed AS SELECT value FROM _nubbist_settings;
    CREATE TRIGGER change_settings AFTER INSERT ON courses BEGIN
      UPDATE _nubbist_settings SET value = 'changed';
    END;
  `)
  const denied: [number, string][] = []
  db.setAuthorizer((action, table, _column, _database, source) => {
    if (source !== null && table === '_nubbist_settings') {
      denied.push([action, source])
      return constants.SQLITE_DENY
    }
    return constants.SQLITE_OK
  })

  expect(() => db.get('SELECT * FROM exposed')).toThrowError(
    expect.objectContaining({ errcode: 23 }),
  )
  expect(() => db.exec(addCourse)).toThrowError(expect.objectContaining({ errcode: 23 }))
  expect(denied).toEqual([
    [constants.SQLITE_READ, 'exposed'],
    [constants.SQLITE_UPDATE, 'change_settings'],
  ])
  expect(db.get('SELECT value FROM _nubbist_settings')?.value).toBe('original')
  expect(db.get('SELECT count(*) AS n FROM courses')?.n).toBe(0n)
})
