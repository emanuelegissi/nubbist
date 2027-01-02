import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { durationMinutes, int64, text } from '@nubbist/contracts/codecs'
import { prepare } from '@nubbist/expressions'
import { expect, onTestFinished, test, vi } from 'vitest'
import { openManagedDocument } from '../src/document.js'
import { managedDocumentPath } from '../src/registry.js'
import * as sqlite from '../src/sqlite.js'

const training = readFileSync(
  new URL('../../../examples/training/schema.sql', import.meta.url),
  'utf8',
)
const denial = expect.objectContaining({ errcode: 23 })

function fixture(extra = '') {
  const root = mkdtempSync(join(tmpdir(), 'nubbist-doc-'))
  onTestFinished(() => rmSync(root, { recursive: true }))
  mkdirSync(join(root, 'documents'))
  const id = randomUUID()
  const path = join(root, managedDocumentPath(id))
  // Offline fixture preparation and evidence only. Business calls use the protected facade.
  function offline<T>(work: (db: ReturnType<typeof sqlite.openDatabase>) => T) {
    const db = sqlite.openDatabase(path)
    try {
      return work(db)
    } finally {
      db.close()
    }
  }
  offline((db) =>
    db.exec(`${training}
 PRAGMA application_id=1234;
 PRAGMA user_version=79;
 INSERT INTO departments VALUES (1,'Safety');
 ${extra}`),
  )
  function inspect() {
    return offline((db) => ({
      ddl: db.all('SELECT type,name,sql FROM sqlite_schema ORDER BY name'),
      rows: db.all('SELECT * FROM departments'),
      version: db.get('PRAGMA user_version'),
      app: db.get('PRAGMA application_id'),
    }))
  }
  const open = (mode: 'initialize' | 'reopen' = 'reopen') => openManagedDocument(root, id, mode)
  const settings = () => offline((db) => db.all('SELECT * FROM _nubbist_settings'))
  return { root, id, path, offline, inspect, open, settings }
}

test('metadata initialization and reopen preserve business DDL, records and SQLite markers', () => {
  const { id, open, inspect, settings } = fixture()
  const before = inspect()
  expect(() => open()).toThrow('missing_metadata')
  open('initialize').close()
  expect(() => open('initialize')).toThrow('reserved_name')
  open().close()
  open().close()
  const after = inspect()
  expect(after.ddl.filter((row) => row.name === '_nubbist_settings')).toHaveLength(1)
  expect({ ...after, ddl: after.ddl.filter((row) => row.name !== '_nubbist_settings') }).toEqual(
    before,
  )
  expect(settings()).toEqual([{ id: 1n, document_id: id, format_version: 1n }])
})

test.each([
  'CREATE TABLE _NuBBist_settings (data TEXT);',
  'CREATE VIEW _NUBBIST_business AS SELECT id FROM departments;',
  'CREATE TRIGGER _nubbist_private AFTER DELETE ON departments BEGIN SELECT 1; END;',
  'CREATE INDEX _Nubbist_index ON departments(name);',
  'CREATE TABLE ordinary (id INTEGER, "_nuBBist_tag" TEXT);',
  'CREATE VIEW ordinary AS SELECT id AS _nubbist_tag FROM departments;',
])('ordinary initialization rejects reserved names and rolls back: %s', (sql) => {
  const { open, inspect } = fixture(sql)
  const before = inspect()
  expect(() => open('initialize')).toThrow('reserved_name')
  expect(inspect()).toEqual(before)
})

test('direct access, schema changes, connection settings and transaction control are denied', () => {
  const { id, open, settings } = fixture()
  const db = open('initialize')
  try {
    expect(Object.keys(db).sort()).toEqual(['close', 'query', 'write'])
    for (const sql of [
      'SELECT * FROM _NUBBIST_Settings',
      'SELECT count(*) FROM main._nubbist_settings',
      'SELECT 1 FROM _nubbist_settings',
      'SELECT * FROM sqlite_schema',
      'PRAGMA table_list',
      "UPDATE departments SET name='bad' RETURNING name",
    ]) {
      expect(() => db.query(sql)).toThrow(denial)
    }
    for (const sql of [
      'DELETE FROM _nubbist_settings',
      "UPDATE _nubbist_settings SET document_id='changed'",
      "INSERT OR REPLACE INTO _nubbist_settings VALUES(1,'changed',12)",
      'DROP TABLE _nubbist_settings',
      'ALTER TABLE departments RENAME TO new_name',
      'PRAGMA user_version=0',
      'PRAGMA trusted_schema=ON',
      'PRAGMA foreign_keys=OFF',
      "ATTACH ':memory:' AS other",
      'COMMIT',
    ])
      expect(() => db.write([{ sql }])).toThrow(denial)
    expect(() => db.query("SELECT load_extension('missing')")).toThrow()
    expect(() => db.query("SELECT * FROM pragma_table_info('_nubbist_settings')")).toThrow()
    expect(db.query('SELECT name FROM departments')).toEqual([{ name: 'Safety' }])
  } finally {
    db.close()
  }
  expect(settings()).toEqual([{ id: 1n, document_id: id, format_version: 1n }])
})

test('nested views and triggers cannot expose or change metadata, including through a cascade', () => {
  const { open, settings, id } = fixture(`
 CREATE VIEW exposed AS SELECT document_id FROM _nubbist_settings;
 CREATE VIEW nested AS SELECT * FROM exposed;
 CREATE TABLE log(value TEXT);
 CREATE TRIGGER copy AFTER INSERT ON log BEGIN INSERT INTO log SELECT * FROM nested; END;
 CREATE TRIGGER relay AFTER UPDATE ON departments BEGIN INSERT INTO log VALUES(new.name); END;
 CREATE TABLE child(id INTEGER REFERENCES departments ON DELETE CASCADE);
 INSERT INTO child VALUES(1);
 CREATE TRIGGER corrupt AFTER DELETE ON child BEGIN UPDATE _nubbist_settings SET format_version=5; END;
 CREATE VIEW labels AS SELECT name FROM departments;
 CREATE TRIGGER hide INSTEAD OF DELETE ON labels BEGIN DELETE FROM _nubbist_settings; END;
 CREATE TABLE link(ref INTEGER REFERENCES _nubbist_settings(id));
 `)
  for (const mode of ['initialize', 'reopen'] as const) {
    const db = open(mode)
    try {
      for (const view of ['exposed', 'nested'])
        expect(() => db.query(`SELECT * FROM ${view}`)).toThrow(denial)
      for (const sql of [
        "INSERT INTO log VALUES ('copy')",
        "UPDATE departments SET name='updated' WHERE id=1",
        'DELETE FROM departments WHERE id=1',
        'DELETE FROM labels',
        'INSERT INTO link VALUES(1)',
      ]) {
        expect(() =>
          db.write([{ sql: "INSERT INTO departments VALUES(2,'first')" }, { sql }]),
        ).toThrow(denial)
        expect(db.query('SELECT * FROM departments')).toEqual([{ id: 1n, name: 'Safety' }])
        expect(db.query('SELECT * FROM child')).toEqual([{ id: 1n }])
        expect(db.query('SELECT * FROM log')).toEqual([])
      }
    } finally {
      db.close()
    }
    expect(settings()).toEqual([{ id: 1n, document_id: id, format_version: 1n }])
  }
})

test('ordinary views, triggers and writes work after rollback, deferred commit failure and recovery', () => {
  const { open, path, root } = fixture(`
 CREATE VIEW labels AS SELECT upper(name) AS label FROM departments;
 CREATE TABLE log(id INTEGER);
 CREATE TRIGGER record AFTER INSERT ON departments BEGIN INSERT INTO log VALUES(new.id); END;
 CREATE TABLE child(ref INTEGER REFERENCES departments DEFERRABLE INITIALLY DEFERRED);
 `)
  const db = open('initialize')
  try {
    expect(() =>
      db.write([
        { sql: "INSERT INTO departments VALUES(2,'rollback')" },
        { sql: 'INSERT INTO child VALUES(999)' },
      ]),
    ).toThrow(/FOREIGN KEY/)
    expect(db.query('SELECT * FROM log')).toEqual([])
    expect(() => db.query('SELECT * FROM _nubbist_settings')).toThrow(denial)
    db.write([
      { sql: 'INSERT INTO departments VALUES(?,?)', values: [2n, 'Technical'] },
      { sql: 'INSERT INTO child VALUES(2)' },
    ])
    expect(db.query('SELECT * FROM log')).toEqual([{ id: 2n }])
    expect(db.query('SELECT * FROM labels ORDER BY label')).toEqual([
      { label: 'SAFETY' },
      { label: 'TECHNICAL' },
    ])
  } finally {
    db.close()
  }
  const backup = join(root, 'backup.sqlite')
  copyFileSync(path, backup)
  open().close()
  copyFileSync(backup, path)
  const recovered = open()
  try {
    expect(recovered.query('SELECT count(*) AS n FROM departments')).toEqual([{ n: 2n }])
    expect(() => recovered.write([{ sql: 'DELETE FROM _nubbist_settings' }])).toThrow(denial)
  } finally {
    recovered.close()
  }
})

test('recovery rejects mismatched identity, unexpected schema and future metadata without rewriting it', () => {
  const { open, offline, settings, id } = fixture()
  open('initialize').close()
  offline((db) => db.run('UPDATE _nubbist_settings SET format_version=99'))
  expect(() => open()).toThrow('unsupported_metadata_version')
  expect(settings()[0].format_version).toBe(99n)
  offline((db) => db.run("UPDATE _nubbist_settings SET format_version=1,document_id='different'"))
  expect(() => open()).toThrow('invalid_metadata')
  offline((db) => db.run('UPDATE _nubbist_settings SET document_id=?', id))
  offline((db) => db.exec('ALTER TABLE _nubbist_settings ADD COLUMN extra TEXT'))
  expect(() => open()).toThrow('invalid_metadata')
})

test.each(['throws', 'ignored'])(
  'policy installation failure (%s) closes the connection and prevents initialization or reopen',
  (failure) => {
    const { open, inspect } = fixture()
    for (const mode of ['initialize', 'reopen'] as const) {
      const before = inspect()
      const original = sqlite.openDatabase
      const closed = vi.fn()
      const spy = vi.spyOn(sqlite, 'openDatabase').mockImplementationOnce((path, mode) => {
        const db = original(path, mode)
        return {
          ...db,
          close() {
            closed()
            db.close()
          },
          setAuthorizer() {
            if (failure === 'throws') throw new Error('installation failed')
          },
        }
      })
      try {
        expect(() => open(mode)).toThrow(/installation failed|metadata_policy_failed/)
        expect(closed).toHaveBeenCalledOnce()
      } finally {
        spy.mockRestore()
      }
      expect(inspect()).toEqual(before)
      const db = open(mode)
      try {
        expect(() => db.query('SELECT * FROM _nubbist_settings')).toThrow(denial)
      } finally {
        db.close()
      }
    }
  },
)

test('trusted schema stays off and approved business foreign-key cascades still work', () => {
  const { open } = fixture(`
  CREATE TABLE assignments (department_id INTEGER REFERENCES departments ON DELETE CASCADE);
  INSERT INTO assignments VALUES (1);
 `)
  const original = sqlite.openDatabase
  const spy = vi.spyOn(sqlite, 'openDatabase').mockImplementationOnce((path, mode) => {
    const db = original(path, mode)
    expect(mode).toBe('managed')
    expect(db.get('PRAGMA trusted_schema')?.trusted_schema).toBe(0n)
    return db
  })
  try {
    const db = open('initialize')
    try {
      db.write([{ sql: 'DELETE FROM departments WHERE id=?', values: [1] }])
      expect(db.query('SELECT * FROM assignments')).toEqual([])
      expect(() => db.query('SELECT count(*) FROM _nubbist_settings')).toThrow(denial)
    } finally {
      db.close()
    }
    expect(spy).toHaveBeenCalledOnce()
  } finally {
    spy.mockRestore()
  }
})

test('the final enforcement check rolls back creation if the policy fails to protect settings', () => {
  const { open, inspect } = fixture()
  const before = inspect()
  const original = sqlite.openDatabase
  const spy = vi.spyOn(sqlite, 'openDatabase').mockImplementationOnce((path, mode) => {
    const db = original(path, mode)
    return {
      ...db,
      setAuthorizer(callback) {
        db.setAuthorizer((action, object, ...rest) =>
          object === '_nubbist_settings'
            ? sqlite.constants.SQLITE_OK
            : (callback?.(action, object, ...rest) ?? sqlite.constants.SQLITE_DENY),
        )
      },
    }
  })
  try {
    expect(() => open('initialize')).toThrow('metadata_policy_failed')
  } finally {
    spy.mockRestore()
  }
  expect(inspect()).toEqual(before)
})

// Fixed §2 projection for an admitted manager with approved course ID, title and start-date sorting.
// The harness supplies the stable user ID independently of the requested key.
function managerFixture() {
  const { open } = fixture(`
    INSERT INTO departments VALUES (2,'Operations'),(5,'Support');
    INSERT INTO department_managers VALUES ('alice',2),('alice',5),('bob',1);
    INSERT INTO courses VALUES
      (10,1,'Hidden','2027-01-01','2027-01-01'),
      (20,2,'First aid','2027-01-02','2027-01-02'),
      (30,5,'Induction','2027-01-03','2027-01-03');
    INSERT INTO employees VALUES
      (11,2,'Ada','private A'),(12,5,'Lee','private B'),(13,1,'Kim','private C');
    INSERT INTO enrolments VALUES (20,11,510),(20,12,15),(10,13,60);
  `)
  open('initialize').close()
  const manager = open()
  onTestFinished(() => manager.close())
  const admin = open()
  onTestFinished(() => admin.close())
  const managed = `WITH managed AS (
    SELECT department_id FROM main.department_managers WHERE user_id = ?
  )`
  // The selection can only narrow current assignments. NULL clears it.
  const selected = `${managed}, selected AS (
    SELECT department_id FROM managed WHERE ? IS NULL OR department_id = ?
  )`
  function departments(userId: string) {
    return manager.query(
      `${managed}
      SELECT id, name FROM main.departments WHERE id IN managed ORDER BY name, id`,
      userId,
    )
  }
  function employees(userId: string, departmentId: bigint | null) {
    return manager.query(
      `${selected}
      SELECT id, full_name FROM main.employees WHERE department_id IN selected ORDER BY id`,
      userId,
      departmentId,
      departmentId,
    )
  }
  function courses(
    userId: string,
    options: {
      id?: bigint
      departmentId?: bigint | null
      search?: string
      descending?: boolean
      limit?: number
      offset?: number
    } = {},
  ) {
    const {
      id = null,
      departmentId = null,
      search = '',
      descending = false,
      limit = 100,
      offset = 0,
    } = options
    const pattern = `%${search.replace(/[!%_]/g, '!$&')}%`
    return manager.query(
      `${selected}
      SELECT c.id, c.title, count(*) OVER () AS visible
      FROM main.courses AS c
      WHERE c.department_id IN selected AND (? IS NULL OR c.id = ?)
      AND c.title LIKE ? ESCAPE '!'
      ORDER BY c.starts_on ${descending ? 'DESC' : 'ASC'}, c.id LIMIT ? OFFSET ?`,
      userId,
      departmentId,
      departmentId,
      id,
      id,
      pattern,
      limit,
      offset,
    )
  }
  const roster = `FROM main.enrolments AS e
    JOIN main.courses AS c ON c.id = e.course_id
    JOIN main.employees AS p ON p.id = e.employee_id
    WHERE c.department_id IN managed AND p.department_id IN managed`
  function labels(userId: string, courseId: bigint) {
    return manager.query(
      `${managed} SELECT p.id, p.full_name AS label ${roster} AND e.course_id = ? ORDER BY p.id`,
      userId,
      courseId,
    )
  }
  // Provide complete, small authorized sets. Check assignments before decoding.
  function formulas(userId: string) {
    return {
      values: {},
      provider(entity: string) {
        if (entity === 'employees')
          return employees(userId, null).map((row) => ({
            id: int64.decode(row.id),
            full_name: text.decode(row.full_name),
          }))
        if (entity !== 'enrolments') throw new Error('unknown entity')
        return manager
          .query(`${managed} SELECT e.course_id, e.employee_id, e.minutes ${roster}`, userId)
          .map((row) => ({
            course_id: int64.decode(row.course_id),
            employee_id: int64.decode(row.employee_id),
            durationSeconds: durationMinutes.decode(row.minutes),
          }))
      },
    }
  }
  // The fixture grants aggregate access only for managed courses and employees.
  // Filter children before the outer join so an empty visible course survives.
  function totals(userId: string) {
    return manager.query(
      `${managed}, visible AS (
        SELECT e.course_id, e.minutes FROM main.enrolments AS e
        JOIN main.employees AS p ON p.id = e.employee_id
        WHERE p.department_id IN managed
      )
      SELECT c.id, count(v.course_id) AS participants, sum(v.minutes) AS minutes
      FROM main.courses AS c LEFT JOIN visible AS v ON v.course_id = c.id
      WHERE c.department_id IN managed
      GROUP BY c.id ORDER BY c.id`,
      userId,
    )
  }
  function filtered(userId: string, departmentId: bigint | null) {
    return {
      courses: courses(userId, { departmentId }),
      employees: employees(userId, departmentId),
    }
  }
  async function sendCoursePage(userId: string, send: (page: ReturnType<typeof courses>) => void) {
    const page = courses(userId, { limit: 1 })
    // Yield with a buffered reply. Keep the final protected read and handoff synchronous.
    await Promise.resolve()
    if (isDeepStrictEqual(page, courses(userId, { limit: 1 }))) send(page)
  }

  const updateTitle = `${managed} UPDATE main.courses SET title = ? WHERE id = ? AND department_id IN managed`

  // Synthetic title-only grant. Recheck each assignment inside the write transaction.
  async function saveTitles(userId: string) {
    const draft = courses(userId).map(({ id, title }) => ({
      sql: updateTitle,
      values: [userId, `${title} updated`, id],
      requireOne: true,
    }))
    await Promise.resolve()
    manager.write(draft)
  }

  // Separate synthetic grant for course titles and enrolment minutes.
  function draftRoster(userId: string, courseId: bigint) {
    const [course] = courses(userId, { id: courseId })
    const rows = manager.query(
      `${managed} SELECT e.employee_id, e.minutes ${roster} AND e.course_id = ? ORDER BY e.employee_id`,
      userId,
      courseId,
    )
    if (!course || rows.length !== 2) throw new Error('expected two visible enrolments')
    const edit = (childCourseId: bigint, row: (typeof rows)[number]) => ({
      sql: `${managed} UPDATE main.enrolments SET minutes = ?
        WHERE course_id = ? AND employee_id = ? AND minutes = ?
        AND (course_id, employee_id) IN (
          SELECT e.course_id, e.employee_id ${roster} AND e.course_id = ?
        )`,
      values: [userId, 60n, childCourseId, row.employee_id, row.minutes, courseId],
      requireOne: true,
    })
    return (secondCourseId = courseId) =>
      manager.write([
        {
          sql: `${updateTitle} AND title = ? AND NOT EXISTS (
            SELECT 1 ${roster} AND e.course_id = ? AND e.employee_id NOT IN (?, ?)
          )`,
          values: [
            userId,
            'Revised',
            courseId,
            course.title,
            courseId,
            rows[0].employee_id,
            rows[1].employee_id,
          ],
          requireOne: true,
        },
        edit(courseId, rows[0]),
        edit(secondCourseId, rows[1]),
      ])
  }

  return {
    courses,
    saveTitles,
    draftRoster,
    sendCoursePage,
    totals,
    admin,
    departments,
    filtered,
    labels,
    formulas,
  }
}

test('manager assignments scope course lists and direct key reads', () => {
  const { courses } = managerFixture()
  expect(courses('alice')).toEqual([
    { id: 20n, title: 'First aid', visible: 2n },
    { id: 30n, title: 'Induction', visible: 2n },
  ])
  expect(courses('bob')).toEqual([{ id: 10n, title: 'Hidden', visible: 1n }])
  expect(courses('unassigned')).toEqual([])
  expect(courses('alice', { id: 20n })).toEqual([{ id: 20n, title: 'First aid', visible: 1n }])
  expect(courses('alice', { id: 10n })).toEqual([])
  expect(courses('alice', { id: 999n })).toEqual([])
})

test('hidden inserts leave visible course rows and counts unchanged', () => {
  const { courses, admin } = managerFixture()
  const before = courses('alice')
  admin.write([{ sql: "INSERT INTO courses VALUES(15,1,'Private','2027-01-01','2027-01-01')" }])
  expect(courses('alice')).toEqual(before)
  expect(courses('alice', { limit: 1 })).toEqual([{ id: 20n, title: 'First aid', visible: 2n }])
  expect(courses('bob')).toEqual([
    { id: 10n, title: 'Hidden', visible: 2n },
    { id: 15n, title: 'Private', visible: 2n },
  ])
})

test('committed revocation immediately affects an open manager reader', () => {
  const { courses, admin } = managerFixture()
  expect(courses('alice')).toHaveLength(2)
  const revoke = (department: bigint) =>
    admin.write([
      {
        sql: 'DELETE FROM department_managers WHERE user_id = ? AND department_id = ?',
        values: ['alice', department],
      },
    ])
  revoke(2n)
  expect(courses('alice', { id: 20n })).toEqual([])
  expect(courses('alice')).toEqual([{ id: 30n, title: 'Induction', visible: 1n }])
  revoke(5n)
  expect(courses('alice')).toEqual([])
  expect(courses('bob')).toHaveLength(1)
})

test.each([
  [2n, 'row', 30n],
  [5n, 'count', 20n],
] as const)(
  'revoking department %s withholds a pending page with a stale %s',
  async (department, _, remaining) => {
    const { sendCoursePage, admin } = managerFixture()
    const send = vi.fn()
    const pending = sendCoursePage('alice', send)
    admin.write([
      {
        sql: 'DELETE FROM department_managers WHERE user_id = ? AND department_id = ?',
        values: ['alice', department],
      },
    ])
    await pending
    expect(send).not.toHaveBeenCalled()

    await sendCoursePage('alice', send)
    expect(send).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ id: remaining, visible: 1n }),
    ])
  },
)

test('a manager page handed off before revocation is delivered once', async () => {
  const { sendCoursePage, admin } = managerFixture()
  const send = vi.fn()
  await sendCoursePage('alice', send)
  expect(send).toHaveBeenCalledExactlyOnceWith([{ id: 20n, title: 'First aid', visible: 2n }])
  admin.write([{ sql: "DELETE FROM department_managers WHERE user_id='alice'" }])
  await sendCoursePage('alice', send)
  expect(send).toHaveBeenNthCalledWith(2, [])
  expect(send).toHaveBeenCalledTimes(2)
})

test('a single-row write rolls back if it matches multiple courses', () => {
  const { admin, courses } = managerFixture()
  const before = courses('alice')
  expect(() =>
    admin.write([{ sql: "UPDATE main.courses SET title = 'Changed'", requireOne: true }]),
  ).toThrow('unexpected_row_count')
  expect(courses('alice')).toEqual(before)
})

test.each(['save', 'revocation'])(
  'manager title save is atomic when %s commits first',
  async (first) => {
    const { saveTitles, admin, courses } = managerFixture()
    const revoke = () =>
      admin.write([
        { sql: "DELETE FROM department_managers WHERE user_id='alice' AND department_id=5" },
      ])
    const pending = saveTitles('alice')
    if (first === 'save') {
      await Promise.all([pending, Promise.resolve().then(revoke)])
    } else {
      revoke()
      await expect(pending).rejects.toThrow('unexpected_row_count')
    }

    const suffix = first === 'save' ? ' updated' : ''
    expect(admin.query('SELECT id, title FROM main.courses ORDER BY id')).toEqual([
      { id: 10n, title: 'Hidden' },
      { id: 20n, title: `First aid${suffix}` },
      { id: 30n, title: `Induction${suffix}` },
    ])
    expect(courses('alice')).toEqual([{ id: 20n, title: `First aid${suffix}`, visible: 1n }])
  },
)

test('a course and both authorized enrolments commit together', () => {
  const { admin, draftRoster } = managerFixture()
  const saveRoster = draftRoster('alice', 20n)
  saveRoster()
  expect(
    admin.query(
      `SELECT title, employee_id, minutes FROM courses
        JOIN enrolments ON id = course_id WHERE id = 20 ORDER BY employee_id`,
    ),
  ).toEqual([
    { title: 'Revised', employee_id: 11n, minutes: 60n },
    { title: 'Revised', employee_id: 12n, minutes: 60n },
  ])
})

test.each([
  ['revoked employee', "DELETE FROM department_managers WHERE user_id='alice' AND department_id=5"],
  ['different parent', 'INSERT INTO enrolments VALUES (30,12,15)'],
  ['new visible child', 'INSERT INTO enrolments VALUES (20,14,30)'],
  ['stale title', "UPDATE courses SET title = 'Concurrent' WHERE id = 20"],
  ['stale minutes', 'UPDATE enrolments SET minutes = 45 WHERE course_id = 20 AND employee_id = 12'],
  ['deleted child', 'DELETE FROM enrolments WHERE course_id = 20 AND employee_id = 12'],
])('roster save rejects %s and preserves committed data', (reason, sql) => {
  const { admin, draftRoster } = managerFixture()
  if (reason === 'new visible child')
    admin.write([{ sql: "INSERT INTO employees VALUES (14,2,'Pat',NULL)" }])
  const saveRoster = draftRoster('alice', 20n)
  admin.write([{ sql }])
  const snapshot = () =>
    admin.query(`SELECT id, title, employee_id, minutes
      FROM courses LEFT JOIN enrolments ON id = course_id ORDER BY id, employee_id`)
  const before = snapshot()
  expect(() => saveRoster(reason === 'different parent' ? 30n : 20n)).toThrow(
    'unexpected_row_count',
  )
  expect(snapshot()).toEqual(before)
})

test.each([
  [20n, 13n],
  [30n, 11n],
])('an unrelated addition (%s, %s) leaves the visible draft valid', (course, employee) => {
  const { admin, draftRoster } = managerFixture()
  const saveRoster = draftRoster('alice', 20n)
  admin.write([{ sql: 'INSERT INTO enrolments VALUES (?,?,30)', values: [course, employee] }])
  saveRoster()
  expect(admin.query('SELECT title FROM courses WHERE id = 20')).toEqual([{ title: 'Revised' }])
  expect(
    admin.query(
      'SELECT minutes FROM enrolments WHERE course_id = ? AND employee_id = ?',
      course,
      employee,
    ),
  ).toEqual([{ minutes: 30n }])
})

test('manager totals expose only course IDs, visible counts and minutes', () => {
  const { totals } = managerFixture()
  expect(totals('alice')).toEqual([
    { id: 20n, participants: 2n, minutes: 525n },
    { id: 30n, participants: 0n, minutes: null },
  ])
  expect(totals('bob')).toEqual([{ id: 10n, participants: 1n, minutes: 60n }])
  expect(totals('unassigned')).toEqual([])
})

test('hidden enrolments cannot affect totals or distinguish an empty course', () => {
  const { totals, admin } = managerFixture()
  const alice = totals('alice')
  const bob = totals('bob')
  admin.write([{ sql: 'INSERT INTO enrolments VALUES (20,13,90),(30,13,120),(10,11,45)' }])
  expect(totals('alice')).toEqual(alice)
  expect(totals('bob')).toEqual(bob)
  admin.write([{ sql: "INSERT INTO department_managers VALUES ('alice',1)" }])
  expect(totals('alice')).toEqual([
    { id: 10n, participants: 2n, minutes: 105n },
    { id: 20n, participants: 3n, minutes: 615n },
    { id: 30n, participants: 1n, minutes: 120n },
  ])
})

test('removing a department drops its courses and its employees from remaining totals', () => {
  const { totals, admin } = managerFixture()
  expect(totals('alice')[0]).toEqual({ id: 20n, participants: 2n, minutes: 525n })
  admin.write([
    { sql: "DELETE FROM department_managers WHERE user_id='alice' AND department_id=5" },
  ])
  expect(totals('alice')).toEqual([{ id: 20n, participants: 1n, minutes: 510n }])
  expect(totals('bob')).toEqual([{ id: 10n, participants: 1n, minutes: 60n }])
})

test('manager title search treats wildcards and escape characters literally', () => {
  const { courses, admin } = managerFixture()
  admin.write([{ sql: "INSERT INTO courses VALUES(40,2,'100%_Ready!','2027-01-04','2027-01-04')" }])
  for (const search of ['%', '_', '!', '%_rEaD']) {
    expect(courses('alice', { search })).toEqual([{ id: 40n, title: '100%_Ready!', visible: 1n }])
  }
  expect(courses('alice', { search: 'hidden' })).toEqual([])
  expect(courses('bob', { search: 'IDD' })).toEqual([{ id: 10n, title: 'Hidden', visible: 1n }])
})

test('manager search filters before counting and paging with stable ties in both directions', () => {
  const { courses, admin } = managerFixture()
  admin.write([
    {
      sql: `INSERT INTO courses VALUES
    (40,5,'Aid basics','2027-01-01','2027-01-01'),
    (15,2,'Advanced AID','2027-01-02','2027-01-02')`,
    },
  ])
  const search = 'aId'
  const first = { id: 40n, title: 'Aid basics', visible: 3n }
  const tied = [
    { id: 15n, title: 'Advanced AID', visible: 3n },
    { id: 20n, title: 'First aid', visible: 3n },
  ]
  expect(courses('alice', { search })).toEqual([first, ...tied])
  admin.write([
    {
      sql: `INSERT INTO courses VALUES
    (5,1,'Hidden aid','2026-12-01','2026-12-01'),
    (50,1,'Private aid','2027-02-01','2027-02-01')`,
    },
  ])
  for (const descending of [false, true]) {
    const expected = descending ? [...tied, first] : [first, ...tied]
    for (const [offset, row] of expected.entries()) {
      expect(courses('alice', { search, descending, limit: 1, offset })).toEqual([row])
    }
    expect(courses('alice', { search, descending, limit: 1, offset: 3 })).toEqual([])
  }
})

test('a repeated manager search loses revoked matches and refreshes the count', () => {
  const { courses, admin } = managerFixture()
  const options = { search: 'i', descending: true, limit: 1 }
  expect(courses('alice', options)).toEqual([{ id: 30n, title: 'Induction', visible: 2n }])
  admin.write([
    { sql: "DELETE FROM department_managers WHERE user_id='alice' AND department_id=5" },
  ])
  expect(courses('alice', options)).toEqual([{ id: 20n, title: 'First aid', visible: 1n }])
  expect(courses('alice', { search: 'duction' })).toEqual([])
})

test('department choices contain only assigned IDs and names', () => {
  const { departments } = managerFixture()
  expect(departments('alice')).toEqual([
    { id: 2n, name: 'Operations' },
    { id: 5n, name: 'Support' },
  ])
  expect(departments('bob')).toEqual([{ id: 1n, name: 'Safety' }])
  expect(departments('unassigned')).toEqual([])
})

test('one department selection narrows courses and employees without private notes', () => {
  const { filtered, courses } = managerFixture()
  expect(filtered('alice', 2n)).toEqual({
    courses: [{ id: 20n, title: 'First aid', visible: 1n }],
    employees: [{ id: 11n, full_name: 'Ada' }],
  })
  expect(filtered('alice', 5n)).toEqual({
    courses: [{ id: 30n, title: 'Induction', visible: 1n }],
    employees: [{ id: 12n, full_name: 'Lee' }],
  })
  expect(courses('alice', { departmentId: 2n, search: 'Induction' })).toEqual([])
  expect(filtered('alice', 1n)).toEqual({ courses: [], employees: [] })
  expect(filtered('alice', 999n)).toEqual({ courses: [], employees: [] })
})

test('a stale department selection stays empty until cleared after revocation', () => {
  const { admin, departments, filtered } = managerFixture()
  const retained = filtered('alice', 2n)
  expect(filtered('alice', 5n).employees).toHaveLength(1)
  admin.write([
    { sql: "DELETE FROM department_managers WHERE user_id='alice' AND department_id=5" },
  ])
  expect(departments('alice')).toEqual([{ id: 2n, name: 'Operations' }])
  expect(filtered('alice', 5n)).toEqual({ courses: [], employees: [] })
  expect(filtered('alice', null)).toEqual(retained)
  expect(filtered('unassigned', null)).toEqual({ courses: [], employees: [] })
})

test('roster labels distinguish equal names by authorized ID and omit private notes', () => {
  const { labels, admin } = managerFixture()
  admin.write([
    { sql: "INSERT INTO employees VALUES (14,2,'Ada','private D')" },
    { sql: 'INSERT INTO enrolments VALUES (20,14,30)' },
  ])
  expect(labels('alice', 20n)).toEqual([
    { id: 11n, label: 'Ada' },
    { id: 12n, label: 'Lee' },
    { id: 14n, label: 'Ada' },
  ])
  expect(labels('alice', 30n)).toEqual([])
})

test('a visible course or employee alone cannot reveal an enrolment label', () => {
  const { labels, admin } = managerFixture()
  admin.write([{ sql: 'INSERT INTO enrolments VALUES (20,13,90),(10,11,45)' }])
  expect(labels('alice', 20n)).toEqual([
    { id: 11n, label: 'Ada' },
    { id: 12n, label: 'Lee' },
  ])
  expect(labels('bob', 10n)).toEqual([{ id: 13n, label: 'Kim' }])
  expect(labels('alice', 10n)).toEqual([])
  expect(labels('bob', 20n)).toEqual([])
  expect(labels('unassigned', 20n)).toEqual([])
  expect(labels('alice', 999n)).toEqual([])
})

test('repeated roster reads recheck both assignments after revocation', () => {
  const { labels, admin } = managerFixture()
  admin.write([{ sql: 'INSERT INTO enrolments VALUES (30,11,45)' }])
  expect(labels('alice', 20n)).toHaveLength(2)
  expect(labels('alice', 30n)).toEqual([{ id: 11n, label: 'Ada' }])
  admin.write([
    { sql: "DELETE FROM department_managers WHERE user_id='alice' AND department_id=5" },
  ])
  expect(labels('alice', 20n)).toEqual([{ id: 11n, label: 'Ada' }])
  expect(labels('alice', 30n)).toEqual([])
})

const managerSchema = {
  variables: {},
  entities: {
    employees: { id: 'string', full_name: 'string' },
    enrolments: { course_id: 'string', employee_id: 'string', durationSeconds: 'number' },
  },
} as const

const minutes = prepare(
  'SUM(enrolments.lookupRecords({course_id:"20"}),"durationSeconds") / 60',
  managerSchema,
)

test('hidden enrolments cannot affect formula totals, existence or conversion errors', () => {
  const { formulas, admin } = managerFixture()
  const alice = formulas('alice')
  const count = prepare('COUNT(enrolments.lookupRecords({course_id:"20"}))', managerSchema)
  expect(count(alice)).toBe(2)
  expect(minutes(alice)).toBe(525)
  admin.write([{ sql: "INSERT INTO enrolments VALUES (20,13,'N/A'),(10,11,45)" }])
  expect(count(alice)).toBe(2)
  expect(minutes(alice)).toBe(525)
  expect(prepare('enrolments.exists({employee_id:"13"})', managerSchema)(alice)).toBe(false)
  expect(prepare('enrolments.exists({course_id:"10"})', managerSchema)(alice)).toBe(false)
  expect(count(formulas('bob'))).toBe(0)
  expect(minutes(formulas('bob'))).toBeNull()
})

test('bound manager formulas recheck assignments on every evaluation', () => {
  const { formulas, admin } = managerFixture()
  const alice = formulas('alice')
  const name = prepare('employees.lookupOne({id:"12"}).full_name', managerSchema)
  expect(name(alice)).toBe('Lee')
  expect(minutes(alice)).toBe(525)
  admin.write([
    { sql: "DELETE FROM department_managers WHERE user_id='alice' AND department_id=5" },
  ])
  expect(name(alice)).toBeNull()
  expect(minutes(alice)).toBe(510)
  expect(prepare('employees.lookupOne({id:"999"}).full_name', managerSchema)(alice)).toBeNull()
})

test('private notes cannot be selected, filtered or inspected in a skipped formula branch', () => {
  for (const expression of [
    'employees.lookupOne({id:"11"}).private_notes',
    'employees.exists({private_notes:"private A"})',
    'true ? "ok" : employees.lookupOne({id:"11"}).private_notes',
  ])
    expect(() => prepare(expression, managerSchema)).toThrow('binding')
})
