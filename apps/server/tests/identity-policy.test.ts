import { int64 } from '@nubbist/contracts/codecs'
import { preparePolicy } from '@nubbist/expressions'
import { expect, test } from 'vitest'
import { allows } from '../src/access.js'
import { openDatabase } from '../src/sqlite.js'

// Synthetic relationship keys use the codec's canonical decimal strings.
// The signed-in principal remains authenticated independently of the link.
const schema = { variables: { record: { assignee_id: 'string' }, user: { id: 'string' } } } as const
const assigned = preparePolicy(
  'record.assignee_id !== null && record.assignee_id === user.id',
  schema,
)
const unassigned = preparePolicy('ISNULL(record.assignee_id)', schema)
const literalNull = preparePolicy('record.assignee_id === null', schema)
const target = {
  documentId: 'training',
  resource: { type: 'entity', id: 'courses' },
  operation: 'read',
} as const
const groups = new Set<string>()
const grant = { ...target, subject: { type: 'authenticated' }, effect: 'allow' } as const

// IS gives two-valued equality. Guard the both-NULL case and keep storage
// checks outside negation. An explicit unassigned rule depends only on the row.
const query = `
  WITH inputs(a, u) AS (VALUES (?, ?)),
  checked AS (
    SELECT a, u, typeof(a) IN ('integer','null') AS validRow,
           typeof(u) IN ('integer','null') AS validUser FROM inputs
  )
  SELECT validRow AND validUser AND a IS NOT NULL AND a IS u AS assigned,
         validRow AND a IS NULL AS unassigned,
         validRow AND validUser AND NOT (a IS NOT NULL AND a IS u) AS survivesDenial
  FROM checked`

const large = 9007199254740992n
test.each([
  [11n, 11n, true, false, false],
  [11n, 12n, false, false, true],
  [0n, 0n, true, false, false],
  [large, large + 1n, false, false, true],
  [large + 1n, large + 1n, true, false, false],
  [null, null, false, true, true],
  [null, 11n, false, true, true],
  [11n, null, false, false, true],
  ['11', 11n, false, false, false],
  [11n, '11', false, false, false],
  [11, 11n, false, false, false],
  [new Uint8Array([11]), 11n, false, false, false],
  [null, '11', false, true, false],
] as const)('nullable integer keys %s and %s', (a, u, match, empty, survives) => {
  const db = openDatabase(':memory:')
  try {
    const expected = {
      assigned: BigInt(match),
      unassigned: BigInt(empty),
      survivesDenial: BigInt(survives),
    }
    expect(db.get(query, a, u)).toEqual(expected)
    const record = () => ({ assignee_id: a === null ? null : int64.decode(a) })
    const condition = () =>
      assigned({ values: { record: record(), user: { id: u === null ? null : int64.decode(u) } } })
    const check = (predicate: typeof unassigned) =>
      allows('alice', groups, target, [
        { ...grant, condition: () => predicate({ values: { record: record() } }) },
      ])
    const deny = { ...grant, effect: 'deny' as const, condition }
    expect(allows('alice', groups, target, [{ ...grant, condition }])).toBe(match)
    expect(check(unassigned)).toBe(empty)
    expect(check(literalNull)).toBe(empty)
    expect(allows('alice', groups, target, [grant, deny])).toBe(survives)
  } finally {
    db.close()
  }
})

test('missing input cannot be tested as NULL or neutralize a denial', () => {
  expect(() => preparePolicy('record.assignee_id === user.id', schema)).toThrow('binding')
  expect(() => assigned({ values: { record: { assignee_id: null }, user: {} } })).toThrow(
    'unavailable',
  )
  for (const predicate of [unassigned, literalNull, assigned]) {
    const condition = () => predicate({ values: { record: {}, user: { id: null } } })
    expect(condition).toThrow('unavailable')
    expect(allows('alice', groups, target, [grant, { ...grant, effect: 'deny', condition }])).toBe(
      false,
    )
  }
})
