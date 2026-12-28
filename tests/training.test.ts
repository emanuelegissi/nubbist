import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

const schema = readFileSync(new URL('../examples/training/schema.sql', import.meta.url), 'utf8')

function trainingDatabase() {
  const db = new DatabaseSync(':memory:')
  db.exec(schema)
  db.exec(`
    PRAGMA foreign_keys = ON;
    INSERT INTO departments VALUES (1, 'Training');
    INSERT INTO employees VALUES (1, 1, 'Sample employee', NULL);
  `)
  return db
}

const addCourse = `
  INSERT INTO courses VALUES (1, 1, 'Training course', '2027-01-12', '2027-01-12');
`

test('a valid enrolment stores 510 minutes', (t) => {
  const db = trainingDatabase()
  t.after(() => db.close())
  db.exec(`BEGIN; ${addCourse} INSERT INTO enrolments VALUES (1, 1, 510); COMMIT;`)
  assert.equal(db.prepare('SELECT minutes FROM enrolments').get()?.minutes, 510)
})

test('rolling back after a missing employee removes the course and its earlier enrolment', (t) => {
  const db = trainingDatabase()
  t.after(() => db.close())
  db.exec(`BEGIN; ${addCourse} INSERT INTO enrolments VALUES (1, 1, 510);`)
  try {
    assert.throws(() => db.exec('INSERT INTO enrolments VALUES (1, 999, 15)'), { errcode: 787 })
  } finally {
    db.exec('ROLLBACK')
  }
  for (const table of ['courses', 'enrolments']) {
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n, 0)
  }
})
