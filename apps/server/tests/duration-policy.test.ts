import { durationMinutes } from '@nubbist/contracts/codecs'
import { preparePolicy } from '@nubbist/expressions'
import { expect, test } from 'vitest'
import { allows } from '../src/access.js'
import { openDatabase } from '../src/sqlite.js'

const target = {
  documentId: 'training',
  resource: { type: 'entity', id: 'enrolments' },
  operation: 'read',
} as const
const grant = { ...target, subject: { type: 'authenticated' }, effect: 'allow' } as const
const schema = { variables: { record: { durationSeconds: 'number' } } } as const
const limit = BigInt(Number.MAX_SAFE_INTEGER) / 60n

// Keep validity outside Boolean operators. A failed conversion must block
// even a negated predicate or a grant with another true branch.
const query = `
  WITH checked AS (
    SELECT rowid AS id, minutes,
      minutes IS NULL OR (typeof(minutes) = 'integer' AND minutes BETWEEN ? AND ?) AS usable
    FROM sample
  ), evaluated AS (
    SELECT *, CASE WHEN usable THEN minutes > ? END AS matches FROM checked
  )
  SELECT minutes, usable, matches,
    usable AND matches IS TRUE AS granted,
    usable AND (NOT matches) IS TRUE AS negated,
    usable AND (1 OR matches) IS TRUE AS compound,
    usable AND matches IS FALSE AS survivesDenial
  FROM evaluated ORDER BY id`

test.each(['', ' STRICT'])(
  'duration policy agrees with SQLite for mixed storage (%s)',
  (strict) => {
    const db = openDatabase(':memory:')
    try {
      db.exec(`CREATE TABLE sample(minutes ${strict ? 'ANY' : ''})${strict};
      INSERT INTO sample VALUES (479),(480),(481),(0),(-1),(NULL),
        ('N/A'),('510'),(510.0),(480.5),(X'FF')`)
      for (const value of [-limit - 1n, -limit, limit, limit + 1n])
        db.run('INSERT INTO sample VALUES (?)', value)

      expect(db.get("SELECT minutes > ? AS raw FROM sample WHERE minutes = 'N/A'", 480n)?.raw).toBe(
        1n,
      )
      for (const threshold of [28800, 0]) {
        const expression = `record.durationSeconds > ${threshold}`
        const above = preparePolicy(expression, schema)
        const belowOrEqual = preparePolicy(`!(${expression})`, schema)
        const either = preparePolicy(`true || (${expression})`, schema)
        const rows = db.all(query, -limit, limit, durationMinutes.encode(threshold))
        expect(rows).toHaveLength(15)
        for (const row of rows) {
          const condition = (evaluate: typeof above) => () => {
            const durationSeconds =
              row.minutes === null ? null : durationMinutes.decode(row.minutes)
            return evaluate({ values: { record: { durationSeconds } } })
          }
          const check = (evaluate: typeof above) =>
            allows('alice', new Set(), target, [{ ...grant, condition: condition(evaluate) }])
          const denied = { ...grant, effect: 'deny' as const, condition: condition(above) }
          expect(row, String(row.minutes)).toMatchObject({
            granted: BigInt(check(above)),
            negated: BigInt(check(belowOrEqual)),
            compound: BigInt(check(either)),
            survivesDenial: BigInt(allows('alice', new Set(), target, [grant, denied])),
          })
        }
        expect(rows[1]).toMatchObject({ minutes: 480n, granted: threshold === 0 ? 1n : 0n })
        expect(rows[2]).toMatchObject({ minutes: 481n, granted: 1n, survivesDenial: 0n })
        // NULL is usable but unknown. Invalid storage fails every decision.
        expect(rows[6]).toMatchObject({ minutes: 'N/A', matches: null, usable: 0n, granted: 0n })
        expect(rows[5]).toMatchObject({
          minutes: null,
          matches: null,
          usable: 1n,
          granted: 0n,
          survivesDenial: 0n,
        })
      }
    } finally {
      db.close()
    }
  },
)
