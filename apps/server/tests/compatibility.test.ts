import { booleanInteger, durationMinutes, int64, text } from '@nubbist/contracts/codecs'
import { expect, test, vi } from 'vitest'
import { scanCompatibility } from '../src/compatibility.js'
import { openDatabase } from '../src/sqlite.js'

const scan = {
  readable: true,
  count: true,
  complete: true,
  limit: 100,
  column: {
    name: 'minutes',
    declaredType: 'INTEGER',
    affinity: 'INTEGER' as const,
    nullable: true,
    defaultSql: 'private default',
  },
  mapping: 'durationMinutes',
  codec: durationMinutes,
  display: (seconds: number) => `${seconds} s`,
}
const visible = { readable: true, example: true, diagnostics: true }

test('mixed cells use actual SQLite storage without modifying the physical table', () => {
  const db = openDatabase(':memory:')
  try {
    db.exec(`CREATE TABLE training(minutes INTEGER);
      INSERT INTO training VALUES(510),('N/A'),(12.5),(X'010203'),(NULL),(''),(9223372036854775807)`)
    const read = () => db.all('SELECT minutes FROM training ORDER BY rowid')
    const before = read()
    const cells = before.map((row) => ({ ...visible, stored: row.minutes }))
    const report = scanCompatibility({ ...scan, cells })
    expect(report).toEqual({
      column: { name: 'minutes', declaredType: 'INTEGER', affinity: 'INTEGER', nullable: true },
      mapping: 'durationMinutes',
      partial: false,
      scanned: 7,
      counts: { valid: 1, null: 1, invalid: 4, error: 1 },
      examples: [
        { state: 'valid', displayed: '30600 s', stored: { storage: 'INTEGER', preview: '510' } },
        { state: 'invalid', reason: 'storage_class', stored: { storage: 'TEXT', preview: 'N/A' } },
        { state: 'invalid', reason: 'storage_class', stored: { storage: 'REAL', preview: '12.5' } },
        { state: 'invalid', reason: 'storage_class', stored: { storage: 'BLOB', byteLength: 3 } },
        { state: 'null', stored: { storage: 'NULL' } },
      ],
    })
    expect(read()).toEqual(before)
  } finally {
    db.close()
  }
})

test('field or count denial never opens the projection and hidden cells do not affect limits or totals', () => {
  const hidden = {
    get stored(): never {
      throw Error('private')
    },
    diagnostics: true,
    example: true,
  }
  const cells = [hidden, { ...visible, stored: 510n }, hidden]
  const display = vi.fn(scan.display)
  const codec = { ...durationMinutes, decode: vi.fn(durationMinutes.decode) }
  const input = { ...scan, codec, display, limit: 1, cells }
  for (const denied of [
    { readable: false },
    { count: false },
    { readable: undefined },
    { count: undefined },
  ]) {
    expect(scanCompatibility({ ...input, ...denied })).toBeUndefined()
  }
  expect(codec.decode).not.toHaveBeenCalled()
  expect(scanCompatibility(input)).toMatchObject({
    partial: false,
    scanned: 1,
    counts: { valid: 1, null: 0, invalid: 0, error: 0 },
  })
  expect(codec.decode).toHaveBeenCalledTimes(1)
  expect(display).toHaveBeenCalledTimes(1)
})

test('partial projections and local limits never claim full coverage', () => {
  const cells = [
    { ...visible, stored: 1n },
    {
      readable: true,
      get stored(): never {
        throw Error('past limit')
      },
    },
  ]
  expect(scanCompatibility({ ...scan, cells, limit: 1 })).toMatchObject({
    partial: true,
    scanned: 1,
  })
  expect(scanCompatibility({ ...scan, cells: [], complete: false })).toMatchObject({
    partial: true,
    scanned: 0,
  })
  expect(scanCompatibility({ ...scan, cells: [] })).toMatchObject({ partial: false, scanned: 0 })
  for (const limit of [0, -1, 1.5, Infinity])
    expect(() => scanCompatibility({ ...scan, cells, limit })).toThrow('invalid_scan_limit')
})

test('counting does not grant examples and examples do not grant diagnostics', () => {
  const display = vi.fn(() => 'yes')
  const report = scanCompatibility({
    ...scan,
    codec: booleanInteger,
    mapping: 'booleanInteger',
    display,
    cells: [
      { readable: true, diagnostics: true, stored: 0n },
      { readable: true, example: true, stored: 1n },
      { readable: true, example: true, stored: 'secret' },
      { ...visible, stored: 2n },
    ],
  })
  expect(report?.counts).toEqual({ valid: 2, null: 0, invalid: 2, error: 0 })
  expect(report?.examples).toEqual([
    { state: 'valid', displayed: 'yes' },
    { state: 'invalid' },
    { state: 'invalid', reason: 'invalid_value', stored: { storage: 'INTEGER', preview: '2' } },
  ])
  expect(display).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(report)).not.toContain('secret')
})

test('previews bound text, preserve exact integers and suppress exception details', () => {
  const long = `${'a'.repeat(78)}📚${'secret'.repeat(200)}`
  const report = scanCompatibility({
    ...scan,
    codec: text,
    mapping: 'text',
    display: String,
    cells: [{ ...visible, stored: long }],
  })
  const clipped = `${'a'.repeat(78)}…`
  expect(report?.examples).toEqual([
    { state: 'valid', displayed: clipped, stored: { storage: 'TEXT', preview: clipped } },
  ])
  const result = scanCompatibility({
    ...scan,
    codec: int64,
    mapping: 'int64',
    display() {
      throw Error('private')
    },
    cells: [{ ...visible, stored: 9223372036854775807n }],
  })
  expect(result?.examples).toEqual([
    {
      state: 'valid',
      reason: 'display_failed',
      stored: { storage: 'INTEGER', preview: '9223372036854775807' },
    },
  ])
})

test('denial skips even the iterator and diagnostic errors are opt-in', () => {
  const denied = {
    [Symbol.iterator](): never {
      throw new Error('opened denied projection')
    },
  }
  expect(scanCompatibility({ ...scan, count: false, cells: denied })).toBeUndefined()
  expect(scanCompatibility({ ...scan, readable: false, cells: denied })).toBeUndefined()
  const stored = 9223372036854775807n
  const report = scanCompatibility({
    ...scan,
    cells: [
      { readable: true, example: true, stored },
      { ...visible, stored },
    ],
  })
  expect(report?.examples).toEqual([
    { state: 'error' },
    { state: 'error', reason: 'overflow', stored: { storage: 'INTEGER', preview: String(stored) } },
  ])
})
