import {
  binary,
  booleanInteger,
  booleanText,
  ConversionError,
  codeCodec,
  dateOnly,
  decodeCell,
  durationMinutes,
  durationSeconds,
  encodeField,
  int64,
  jsonText,
  real,
  scaledInteger,
  text,
  timeOnly,
  unixSeconds,
  utcInstant,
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

test('REAL round trips preserve approximate values including percentage fractions', () => {
  const db = database()
  db.exec('CREATE TABLE samples(amount REAL NOT NULL) STRICT')
  for (const amount of [
    0,
    -12,
    1234.56,
    -12345.67,
    0.125,
    0.1 + 0.2,
    Number.MIN_VALUE,
    Number.MAX_SAFE_INTEGER,
  ]) {
    db.run('INSERT INTO samples VALUES (?)', real.encode(amount))
    const row = db.get(
      'SELECT amount,typeof(amount) AS storage FROM samples ORDER BY rowid DESC LIMIT 1',
    )
    expect(row?.storage).toBe('real')
    const decoded = real.decode(row?.amount)
    expect(decoded).toBe(amount)
    expect(real.encode(JSON.parse(JSON.stringify(decoded)))).toBe(amount)
  }
  expect(real.encode(-0)).toBe(0)
})

test('REAL rejects unsafe and non-finite numbers and never converts another storage class', () => {
  for (const amount of [
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    Number.MIN_SAFE_INTEGER - 1,
  ]) {
    expect(() => real.encode(amount)).toThrow(ConversionError)
    expect(() => real.decode(amount)).toThrow(ConversionError)
  }
  for (const amount of ['0.1', 1n, true, new Uint8Array()]) {
    expect(decodeCell(real, amount)).toEqual({ state: 'invalid', reason: 'storage_class' })
    expect(() => encodeField(real, { amount }, 'amount', true)).toThrow(ConversionError)
  }
  expect(decodeCell(real, null)).toEqual({ state: 'null' })
})

test.each([
  ['EUR', 2, '92233720368547758.07', 9223372036854775807n],
  ['EUR', 2, '-92233720368547758.08', -9223372036854775808n],
  ['USD', 2, '-0.01', -1n],
  ['EUR', 2, '0.00', 0n],
  ['JPY', 0, '9007199254740993', 9007199254740993n],
  ['kg', 4, '1234.5600', 12345600n],
  ['fraction', 3, '0.125', 125n],
  ['fraction', 4, '0.0001', 1n],
  ['fraction', 100, `0.${'0'.repeat(99)}1`, 1n],
] as const)(
  'exact %s at scale %i preserves %s through JSON and SQLite',
  (unit, scale, amount, stored) => {
    const db = database()
    db.exec('CREATE TABLE exact(value INTEGER NOT NULL) STRICT')
    const codec = scaledInteger({ unit, scale })
    db.run('INSERT INTO exact VALUES(?)', codec.encode({ unit, amount }))
    const row = db.get('SELECT value,typeof(value) AS storage FROM exact')
    expect(row).toEqual({ value: stored, storage: 'integer' })
    const json = JSON.parse(JSON.stringify(codec.decode(row?.value)))
    expect(json).toEqual({ amount, unit })
    expect(codec.encode(json)).toBe(stored)
  },
)

test('scale and unit are explicit and cannot silently round or reinterpret an edit', () => {
  const unit = 'EUR'
  const codec = scaledInteger({ scale: 2, unit })
  for (const scale of [-1, 0.5, NaN, Infinity, 101])
    expect(() => scaledInteger({ scale, unit })).toThrow('invalid_value')
  for (const bad of ['', ' ', ' EUR'])
    expect(() => scaledInteger({ scale: 2, unit: bad })).toThrow('invalid_value')
  expect(codec.encode({ amount: '1', unit })).toBe(100n)
  expect(codec.encode({ amount: '-0.1', unit })).toBe(-10n)
  for (const amount of ['0.001', '1.230', '-1.999'])
    expect(() => codec.encode({ amount, unit })).toThrow('precision_loss')
  for (const amount of ['92233720368547758.08', '-92233720368547758.09'])
    expect(() => codec.encode({ amount, unit })).toThrow('overflow')
  expect(() => codec.encode({ amount: '1.00', unit: 'USD' })).toThrow('invalid_value')
  for (const amount of [
    '',
    '01',
    '+1',
    '-',
    '1.',
    '.10',
    '1e2',
    '1,50',
    ' 1',
    '12%',
    '1'.repeat(1000),
    0.1,
    10n,
    null,
  ])
    expect(() => encodeField(codec, { price: { amount, unit } }, 'price', false)).toThrow(
      'invalid_value',
    )
  for (const stored of [125, '125', new Uint8Array()])
    expect(decodeCell(codec, stored)).toEqual({ state: 'invalid', reason: 'storage_class' })
  expect(encodeField(codec, {}, 'price', true)).toBeUndefined()
  expect(encodeField(codec, { price: null }, 'price', true)).toBeNull()
})

test.each([
  ['0001-01-01T00:00:00Z', -62135596800n],
  ['1969-12-31T23:59:59Z', -1n],
  ['1970-01-01T00:00:00Z', 0n],
  ['2000-02-29T12:34:56Z', 951827696n],
  ['9999-12-31T23:59:59Z', 253402300799n],
] as const)('ISO fields and Unix seconds round trip %s in STRICT SQLite', (instant, seconds) => {
  const db = database()
  db.exec('CREATE TABLE moments(day TEXT, clock TEXT, instant TEXT, epoch INTEGER) STRICT')
  const day = instant.slice(0, 10)
  const clock = instant.slice(11, 19)
  db.run(
    'INSERT INTO moments VALUES(?,?,?,?)',
    dateOnly.encode(day),
    timeOnly.encode(clock),
    utcInstant.encode(instant),
    unixSeconds.encode(instant),
  )
  const row = db.get('SELECT * FROM moments')
  expect(row).toEqual({ day, clock, instant, epoch: seconds })
  expect(dateOnly.decode(row?.day)).toBe(day)
  expect(timeOnly.decode(row?.clock)).toBe(clock)
  expect(utcInstant.decode(row?.instant)).toBe(instant)
  expect(unixSeconds.decode(row?.epoch)).toBe(instant)
})

test('temporal codecs reject invalid calendars, rollover and implicit instant conventions', () => {
  for (const value of [
    '0000-01-01',
    '1900-02-29',
    '2027-04-31',
    '2027-13-01',
    '2027-1-2',
    '2027-01-01T00:00:00Z',
  ]) {
    expect(decodeCell(dateOnly, value).state).toBe('invalid')
    expect(() => dateOnly.encode(value)).toThrow('invalid_value')
  }
  for (const value of ['24:00:00', '12:60:00', '23:59:60', '03:15', '12:00:00Z'])
    expect(() => timeOnly.encode(value)).toThrow('invalid_value')
  for (const value of [
    '2027-02-29T12:00:00Z',
    '2027-01-01T24:00:00Z',
    '2027-01-01T00:00:00',
    '2027-01-01T00:00:00+01:00',
    '2027-01-01T00:00:00.001Z',
  ]) {
    expect(() => utcInstant.encode(value)).toThrow('invalid_value')
    expect(() => unixSeconds.encode(value)).toThrow('invalid_value')
  }
  expect(decodeCell(unixSeconds, 0).state).toBe('invalid')
  expect(decodeCell(dateOnly, 0n).state).toBe('invalid')
  expect(decodeCell(timeOnly, null)).toEqual({ state: 'null' })
  for (const value of [-62135596801n, 253402300800n])
    expect(decodeCell(unixSeconds, value)).toEqual({ state: 'error', message: 'overflow' })
})

test.each(['', ' STRICT'])(
  'TEXT preserves authored values, empty strings and explicit NULL (%s)',
  (strict) => {
    const db = database()
    db.exec(`CREATE TABLE notes(value TEXT DEFAULT 'default')${strict}`)
    for (const value of [
      '',
      ' ',
      '00042',
      '  Città\r\n📚  ',
      'a\0b',
      'e\u0301',
      'https://example.test/a',
      'a@example.test',
      null,
    ]) {
      const stored = encodeField(text, { value }, 'value', true)
      if (stored === undefined) throw new Error('missing text')
      db.run('INSERT INTO notes VALUES(?)', stored)
      const row = db.get('SELECT value FROM notes ORDER BY rowid DESC LIMIT 1')
      expect(decodeCell(text, row?.value)).toEqual(
        value === null ? { state: 'null' } : { state: 'valid', value },
      )
    }
    expect(encodeField(text, {}, 'value', true)).toBeUndefined()
    expect(() => text.encode('\ud800')).toThrow('invalid_value')
    for (const value of [0n, 1, true, new Uint8Array()]) {
      expect(() => encodeField(text, { value }, 'value', false)).toThrow('invalid_value')
      expect(decodeCell(text, value)).toEqual({ state: 'invalid', reason: 'storage_class' })
    }
  },
)

test('Boolean TEXT uses exact distinct tokens, including empty text', () => {
  const tokens = { true: 'Sì', false: '' }
  const flag = booleanText(tokens)
  tokens.true = 'changed'
  expect(flag.encode(true)).toBe('Sì')
  expect(flag.encode(false)).toBe('')
  expect(flag.decode('Sì')).toBe(true)
  expect(flag.decode('')).toBe(false)
  expect(decodeCell(flag, null)).toEqual({ state: 'null' })
  for (const value of ['sì', 'Sì ', '0', 0n]) expect(decodeCell(flag, value).state).toBe('invalid')
  expect(() => encodeField(flag, { v: 1 }, 'v', true)).toThrow('invalid_value')
  expect(() => booleanText({ true: 'x', false: 'x' })).toThrow('invalid_value')
})

test('choice codes and reference components retain storage type and identity across JSON', () => {
  const db = database()
  db.exec('CREATE TABLE codes(region TEXT, item INTEGER, PRIMARY KEY(region,item)) STRICT')
  const choices = ['001', '1']
  const region = codeCodec('text', choices)
  choices.push('Display label')
  const item = codeCodec('integer')
  const key = [region.decode('001'), item.decode(9223372036854775807n)]
  const [a, b] = JSON.parse(JSON.stringify(key))
  db.run('INSERT INTO codes VALUES(?,?)', region.encode(a), item.encode(b))
  const row = db.get('SELECT * FROM codes')
  expect([region.decode(row?.region), item.decode(row?.item)]).toEqual(key)
  expect(region.decode('1')).not.toEqual(item.decode(1n))
  expect(() => region.encode(item.decode(1n))).toThrow('invalid_value')
  expect(() => region.encode({ type: 'text', value: 'Display label' })).toThrow('invalid_value')
  expect(decodeCell(region, 'retired').state).toBe('invalid')
  expect(() => codeCodec('integer', ['01'])).toThrow('invalid_value')
  expect(() => codeCodec('text', ['x', 'x'])).toThrow('invalid_value')
  const choice = codeCodec('integer', ['1', '2'])
  expect(choice.encode(choice.decode(2n))).toBe(2n)
  expect(() => choice.decode(3n)).toThrow('invalid_value')
  expect(() => choice.decode('2')).toThrow('storage_class')
})

test('JSON validation retains original text and distinguishes JSON null from SQL NULL', () => {
  for (const value of [
    'null',
    'false',
    '[]',
    '"hello"',
    ' { "x": 9007199254740993, "x": 1.2300 }\n',
  ]) {
    expect(jsonText.encode(jsonText.decode(value))).toBe(value)
    expect(decodeCell(jsonText, value)).toEqual({ state: 'valid', value })
  }
  expect(decodeCell(jsonText, null)).toEqual({ state: 'null' })
  for (const invalid of ['', '[1,]', '{"private":broken}', 'NaN']) {
    expect(decodeCell(jsonText, invalid)).toEqual({ state: 'invalid', reason: 'invalid_value' })
    expect(() => jsonText.encode(invalid)).toThrow('invalid_value')
    expect(text.decode(invalid)).toBe(invalid)
  }
})

test('BLOBs expose only size and survive unrelated edits, including empty BLOBs', () => {
  const db = database()
  db.exec(
    "CREATE TABLE files(name TEXT, data BLOB) STRICT; INSERT INTO files VALUES('a',X'00FF01'),('b',X''),('c',NULL)",
  )
  const read = () => db.all('SELECT data FROM files ORDER BY rowid')
  const before = read()
  expect(before.map((row) => decodeCell(binary, row.data))).toEqual([
    { state: 'valid', value: { byteLength: 3 } },
    { state: 'valid', value: { byteLength: 0 } },
    { state: 'null' },
  ])
  expect(decodeCell(binary, 'bytes').state).toBe('invalid')
  for (const data of [null, new Uint8Array(), { byteLength: 3 }]) {
    expect(() => encodeField(binary, { data }, 'data', true)).toThrow('read_only')
  }
  expect(() => binary.encode({ byteLength: 3 })).toThrow('read_only')
  expect(encodeField(binary, {}, 'data', true)).toBeUndefined()
  db.run('UPDATE files SET name=?', text.encode('updated'))
  expect(read()).toEqual(before)
})
