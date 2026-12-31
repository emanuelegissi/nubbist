import { readFileSync } from 'node:fs'
import { detail, durationUpdate, recordKey, records, sampleUpdate } from '@nubbist/contracts'
import { dateOnly, durationMinutes, real } from '@nubbist/contracts/codecs'
import type { FastifyInstance } from 'fastify'
import { openDatabase } from './sqlite.ts'

const schema = readFileSync(
  new URL('../../../examples/training/schema.sql', import.meta.url),
  'utf8',
)

// One authorised employee per projection keeps the composite key on the server.
const groups = {
  safety: { department: 1, employee: 11, editable: ['101', '102'] },
  technical: { department: 2, employee: 22, editable: ['201', '202'] },
}

export function registerTraining(app: FastifyInstance, path: string) {
  const db = openDatabase(path)
  app.addHook('onClose', async () => db.close())
  if (!db.get("SELECT 1 FROM sqlite_schema WHERE name = 'enrolments'")) {
    db.transaction(() => {
      db.exec(schema)
      db.exec(`
        INSERT INTO departments VALUES (1, 'Safety'), (2, 'Technical');
        INSERT INTO employees VALUES (11, 1, 'Ada Rossi', NULL), (22, 2, 'Luca Bianchi', NULL);
        INSERT INTO courses VALUES
          (101, 1, 'Fire safety', '2027-01-12', '2027-01-12'),
          (102, 1, 'First aid', '2027-02-08', '2027-02-08'),
          (103, 1, 'Risk assessment', '2027-03-16', '2027-03-16'),
          (201, 2, 'Data analysis', '2027-01-18', '2027-01-18'),
          (202, 2, 'Network basics', '2027-02-12', '2027-02-12'),
          (203, 2, 'Database design', '2027-03-22', '2027-03-22');
        INSERT INTO enrolments VALUES
          (101,11,480),(102,11,510),(103,11,240),
          (201,22,360),(202,22,480),(203,22,600);
      `)
    })
  }

  // The numeric demonstration lasts only for this fixture connection.
  db.exec(`CREATE TEMP TABLE samples (course_id INTEGER, employee_id INTEGER, amount REAL,
    PRIMARY KEY(course_id,employee_id));
    INSERT INTO samples SELECT course_id, employee_id, 1234.56 FROM enrolments;`)

  function project({ minutes, sample, startsOn, ...row }: Record<string, unknown>) {
    return detail.parse({
      ...row,
      durationSeconds: durationMinutes.decode(minutes),
      sample: real.decode(sample),
      startsOn: dateOnly.decode(startsOn),
    })
  }
  const projection = `
        SELECT CAST(c.id AS TEXT) AS key, c.title, c.starts_on AS startsOn,
               e.full_name AS employee, r.minutes, s.amount AS sample
        FROM enrolments r JOIN courses c ON c.id = r.course_id
        JOIN temp.samples s USING (course_id, employee_id)
        JOIN employees e ON e.id = r.employee_id AND e.department_id = c.department_id
        WHERE c.department_id = ? AND e.id = ?
`
  // The Card has its own fixed scope, independent of the publishing Table.
  app.get<{ Params: { key: string } }>('/api/fixtures/safety/:key', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    const key = recordKey.safeParse(request.params.key)
    if (!key.success) return reply.code(400).send()
    const { department, employee } = groups.safety
    const row = db.get(`${projection} AND c.id = ?`, department, employee, BigInt(key.data))
    if (!row) return reply.code(404).send()
    return project(row)
  })

  for (const [group, scope] of Object.entries(groups)) {
    const route = `/api/fixtures/${group}`
    app.get(route, async (_, reply) => {
      reply.header('Cache-Control', 'no-store')
      const rows = db.all(`${projection} ORDER BY c.id LIMIT 10`, scope.department, scope.employee)
      return records.parse(
        rows.map((row) => ({
          ...project(row),
          canEdit: scope.editable.includes(String(row.key)),
        })),
      )
    })

    app.patch(route, async (request, reply) => {
      const parsed = durationUpdate.or(sampleUpdate).safeParse(request.body)
      if (!parsed.success) return reply.code(400).send()
      const update = parsed.data
      const { key } = update
      if (!scope.editable.includes(key)) return reply.code(403).send()
      const conflict = new Error('Unavailable or changed enrolment')
      try {
        db.transaction(() => {
          if ('sample' in update) {
            const result = db.run(
              `UPDATE temp.samples SET amount = ?
               WHERE course_id = ? AND employee_id = ? AND amount = ?
               AND EXISTS (SELECT 1 FROM (${projection}) WHERE key = ?)`,
              real.encode(update.sample),
              BigInt(key),
              scope.employee,
              real.encode(update.expectedSample),
              scope.department,
              scope.employee,
              key,
            )
            if (result.changes !== 1n) throw conflict
            return
          }
          const { durationSeconds, expectedSeconds } = update
          const result = db.run(
            `
            UPDATE enrolments SET minutes = ?
            WHERE course_id = ? AND employee_id = ? AND minutes = ?
              AND EXISTS (SELECT 1 FROM courses c JOIN employees e ON e.department_id = c.department_id
                          WHERE c.id = enrolments.course_id AND e.id = enrolments.employee_id
                            AND c.department_id = ?)`,
            durationMinutes.encode(durationSeconds),
            BigInt(key),
            scope.employee,
            durationMinutes.encode(expectedSeconds),
            scope.department,
          )
          if (result.changes !== 1n) throw conflict
        })
        return reply.code(204).send()
      } catch (error) {
        return reply.code(error === conflict ? 409 : 500).send()
      }
    })
  }
}
