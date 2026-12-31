import {
  booleanInteger,
  ConversionError,
  decodeCell,
  durationMinutes,
  durationSeconds,
  encodeField,
  int64,
} from '@nubbist/contracts/codecs'
import { expect, onTestFinished, test } from 'vitest'
import { openDatabase } from '../src/sqlite.js'

function database() {
  const db = openDatabase(':memory:')
  onTestFinished(() => db.close())
  return db
}

test('signed integers survive SQLite, JSON and re-encoding without narrowing', () => {
  const db = database()
  db.exec('CREATE TABLE numbers(n INTEGER NOT NULL) STRICT')
  for (const n of [
    -(1n << 63n),
    -9007199254740993n,
    -1n,
    0n,
    1n,
    9007199254740993n,
    (1n << 63n) - 1n,
  ]) {
    db.run('INSERT INTO numbers VALUES (?)', n)
    const cell = decodeCell(int64, db.get('SELECT n FROM numbers WHERE n=?', n)?.n)
    const json = JSON.parse(JSON.stringify(cell))
    expect(json).toEqual({ state: 'valid', value: String(n) })
    expect(int64.encode(json.value)).toBe(n)
  }
  for (const invalid of [
    '-9223372036854775809',
    '9223372036854775808',
    '1'.repeat(1000),
    '01',
    '-0',
    '+1',
    ' 1',
    '1\n',
    '1e2',
    '0.0',
    '',
    0,
    1n,
    false,
  ]) {
    expect(() => encodeField(int64, { n: invalid }, 'n', false)).toThrow(ConversionError)
  }
})

test('elapsed seconds convert exactly at either storage unit and reject unsafe edits', () => {
  for (const [codec, unit] of [
    [durationMinutes, 60n],
    [durationSeconds, 1n],
  ] as const) {
    const max = BigInt(Number.MAX_SAFE_INTEGER) / unit
    for (const n of [-max, 0n, 1n, 510n, max]) {
      const seconds = codec.decode(n)
      expect(seconds).toBe(Number(n * unit))
      expect(codec.encode(seconds)).toBe(n)
    }
    for (const n of [max + 1n, -max - 1n]) {
      expect(decodeCell(codec, n)).toEqual({ state: 'error', message: 'overflow' })
    }
    for (const value of [Infinity, -Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, 1.5, '60', true]) {
      expect(() => encodeField(codec, { value }, 'value', true)).toThrow(ConversionError)
    }
  }
  expect(durationMinutes.encode(33300)).toBe(555n)
  expect(durationSeconds.encode(33301)).toBe(33301n)
  expect(() => durationMinutes.encode(33301)).toThrow('precision_loss')
})

test('Boolean decoding checks values even in STRICT INTEGER columns', () => {
  const db = database()
  db.exec('CREATE TABLE flags(flag INTEGER) STRICT; INSERT INTO flags VALUES(0),(1),(2),(NULL)')
  expect(
    db
      .all('SELECT flag FROM flags ORDER BY rowid')
      .map((row) => decodeCell(booleanInteger, row.flag)),
  ).toEqual([
    { state: 'valid', value: false },
    { state: 'valid', value: true },
    { state: 'invalid', reason: 'invalid_value' },
    { state: 'null' },
  ])
  expect(booleanInteger.encode(true)).toBe(1n)
  expect(booleanInteger.encode(false)).toBe(0n)
  for (const flag of [0, 1, 1n, 'false', {}, []])
    expect(() => encodeField(booleanInteger, { flag }, 'flag', false)).toThrow('invalid_value')
})

test.each(['', ' STRICT'])(
  'mixed storage is classified independently without coercion or leaking input (%s)',
  (strict) => {
    const db = database()
    db.exec(`CREATE TABLE mixed (minutes ${strict ? 'ANY' : ''}, flag INTEGER)${strict};
    INSERT INTO mixed VALUES(510,1),('510',1),('N/A',1),('',1),(12.5,1),(510.0,1),(X'FF',1),(NULL,1),(0,1)`)
    const read = () =>
      db.all('SELECT minutes, typeof(minutes) AS storage, flag FROM mixed ORDER BY rowid')
    const rows = read()
    expect(rows.map((row) => row.storage)).toEqual([
      'integer',
      'text',
      'text',
      'text',
      'real',
      'real',
      'blob',
      'null',
      'integer',
    ])
    const invalid = { state: 'invalid', reason: 'storage_class' }
    expect(rows.map((row) => decodeCell(durationMinutes, row.minutes))).toEqual([
      { state: 'valid', value: 30600 },
      invalid,
      invalid,
      invalid,
      invalid,
      invalid,
      invalid,
      { state: 'null' },
      { state: 'valid', value: 0 },
    ])
    expect(rows.every((row) => booleanInteger.decode(row.flag))).toBe(true)
    expect(read()).toEqual(rows)
  },
)

test('omission preserves defaults and unrelated legacy values, explicit NULL clears', () => {
  const db = database()
  db.exec('CREATE TABLE sample(minutes INTEGER DEFAULT 510, flag INTEGER DEFAULT 1)')
  function insert(changes: Record<string, unknown>) {
    const value = encodeField(durationMinutes, changes, 'minutes', true)
    if (value === undefined) db.run('INSERT INTO sample DEFAULT VALUES')
    else db.run('INSERT INTO sample(minutes) VALUES(?)', value)
  }
  insert({})
  insert({ minutes: null })
  insert({ minutes: 0 })
  expect(() => insert({ minutes: 33301 })).toThrow('precision_loss')
  expect(db.all('SELECT minutes FROM sample ORDER BY rowid')).toEqual([
    { minutes: 510n },
    { minutes: null },
    { minutes: 0n },
  ])
  db.exec("UPDATE sample SET minutes='N/A' WHERE rowid=1")
  const changes = { flag: false }
  expect(encodeField(durationMinutes, changes, 'minutes', true)).toBeUndefined()
  const flag = encodeField(booleanInteger, changes, 'flag', false)
  if (flag === undefined) throw new Error('missing flag')
  db.run('UPDATE sample SET flag=? WHERE rowid=1', flag)
  expect(db.get('SELECT * FROM sample WHERE rowid=1')).toEqual({ minutes: 'N/A', flag: 0n })
  expect(() => encodeField(durationMinutes, { minutes: null }, 'minutes', false)).toThrow(
    'null_not_allowed',
  )
  expect(() => insert({ minutes: undefined })).toThrow('invalid_value')
  expect(encodeField(int64, {}, 'constructor', true)).toBeUndefined()
})

test('processing failures have bounded diagnostics', () => {
  const codec = {
    ...int64,
    decode() {
      throw new Error('private data')
    },
  }
  expect(decodeCell(codec, 1n)).toEqual({ state: 'error', message: 'conversion_failed' })
  expect(decodeCell(int64, undefined)).toEqual({ state: 'error', message: 'conversion_failed' })
})
