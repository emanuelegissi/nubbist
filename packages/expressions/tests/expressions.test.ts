import {
  ExpressionError,
  failed,
  prepare,
  preparePolicy,
  prepareStyle,
  type Row,
} from '@nubbist/expressions'
import { expect, test, vi } from 'vitest'
import {
  context,
  errors,
  examples,
  outcome,
  pageOutcome,
  pagePolicies,
  policies,
  schema,
  styleOutcome,
  styles,
} from './examples.ts'

test.each(examples)('%s', (source, expected) => {
  expect(outcome(source)).toEqual(expected)
})
test.each(errors)('reports %s as %s', (source, code) => {
  expect(outcome(source)).toEqual({ error: code })
})

test.each([
  'record',
  'unknown',
  'this',
  'globalThis',
  'window.document',
  'process.env',
  'Math.random()',
  'record.constructor',
  'record.__proto__',
  'draft.department?.prototype',
  'record.toString()',
  'record["id"]',
  'record?.["id"]',
  'record[value]',
  'record.id = 1',
  'record.id++',
  '--value',
  'record.id += 1',
  'value == 1',
  'true & false',
  '2 ** 3',
  '1;',
  '1, 2',
  '1()',
  'true ?? false || true',
  'true && false ?? true',
  '1e-900',
  '1.00000000000000001',
  '(1,2)',
  'ROUND(1 2)',
  'DURATION(1,,2)',
  'DURATION(1,2)',
  'SUM()',
  'ARROTONDA(1, 2)',
  'round(1, 2)',
  'ROUND?.(1, 2)',
  'record.full_name.trim(1)',
  'record.full_name.toLocaleLowerCase()',
  'record.id.trim()',
  'value()',
  'new Date()',
  'import("x")',
  'await value',
  '() => 5',
  'while(true) {}',
  'for(;;){}',
  'class A {}',
  '[1,2]',
  '({id: 1})',
  'record.id + "1"',
  'true + 1',
  '"2" * 1',
  'record.id === "101"',
  'false < true',
  '!1',
  '"a" && true',
  'value ? 1 : 2',
  'false ? 1 : "x"',
  'true ? record.id : unknown',
  'record.private_notes',
  'missing.lookupOne({id:1}).name',
  'employees.lookupOne({}).full_name',
  'employees.lookupOne({id: "11"}).full_name',
  'employees.lookupOne({id:11 id:12}).full_name',
  'employees.lookupOne({id:11,id:12}).full_name',
  'employees.lookupOne({[value]:1}).full_name',
  'employees.lookupOne({id}).full_name',
  'employees.lookupOne({id: record.id+1}).full_name',
  'employees.lookupOne({id:employees.lookupOne({id:11}).id}).full_name',
  'employees.lookupOne({secret:1}).full_name',
  'employees.lookupOne({id:11}).secret',
  'employees.lookupOne({id:11})',
  'employees.lookupRecords({id:11})',
  'COUNT(employees.lookupRecords({id:11}),1)',
  'SUM(draft.enrolments,record.full_name)',
  'SUM(draft.enrolments,"secret")',
  'SUM(employees.lookupRecords({id:11}),"full_name")',
  'COUNT(enrolments.lookupRecords({course_id:record.id}).map(x=>x))',
  'COUNT(enrolments.lookupRecords({course_id:record.id}).filter(record))',
  'COUNT(enrolments.lookupRecords({course_id:record.id}, "SELECT * FROM units"))',
])('rejects before evaluation, including in an inactive branch: %s', (source) => {
  expect(() => prepare(source, schema)).toThrow(ExpressionError)
  expect(() => prepare(`true ? null : (${source})`, schema)).toThrow(ExpressionError)
})

test('only evaluates selected branches, with no reads while binding', () => {
  const provider = vi.fn(() => [])
  const count = 'COUNT(employees.lookupRecords({id:11}))'
  for (const source of [
    `true || ${count}>0`,
    `false && ${count}>0`,
    `1 ?? ${count}`,
    `null ? ${count} : ${count}`,
    `true ? 1 : ${count}`,
  ]) {
    prepare(source, schema)({ ...context, provider })
  }
  expect(provider).not.toHaveBeenCalled()
  const expression = prepare(count, schema)
  expect(provider).not.toHaveBeenCalled()
  expect(expression({ ...context, provider })).toBe(0)
  expect(provider).toHaveBeenCalledExactlyOnceWith('employees')
})

test('exists skips unnecessary reads and distinguishes missing data from no match', () => {
  const provider = vi.fn((): Row[] => [{ id: 11 }, {}])
  const run = { ...context, provider }
  const exists = prepare('employees.exists({id:11})', schema)
  expect(prepare('employees.exists({id:draft.hours})', schema)(run)).toBe(false)
  expect(prepare('true || employees.exists({id:11})', schema)(run)).toBe(true)
  expect(provider).not.toHaveBeenCalled()
  expect(exists(run)).toBe(true)
  expect(provider).toHaveBeenCalledExactlyOnceWith('employees')
  expect(() => exists({ values: {} })).toThrow('unavailable')
  expect(() => exists({ values: {}, provider: () => [{}] })).toThrow('unavailable')
})

test('only declared own data properties can provide values', () => {
  const read = prepare('record.id ?? 7', schema)
  const getter = vi.fn(() => 5)
  for (const record of [
    {},
    Object.create({ id: 2 }),
    Object.defineProperty({}, 'id', { get: getter }),
  ]) {
    expect(() => read({ values: { record } })).toThrow('unavailable')
  }
  expect(getter).not.toHaveBeenCalled()
  expect(read({ values: { record: { id: null } } })).toBe(7)
  for (const id of [Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, '1', false, failed] as const) {
    expect(() => read({ values: { record: { id } } })).toThrow(ExpressionError)
  }
  const ref = prepare('draft.department?.name ?? "Missing"', schema)
  expect(ref({ values: { draft: { department: { name: 'Liguria' } } } })).toBe('Liguria')
  expect(() => ref({ values: { draft: {} } })).toThrow('unavailable')
  expect(() => ref({ values: { draft: { department: {} } } })).toThrow('unavailable')
})

test('rejects excessive nesting, AST size, intermediate text and lookup work', () => {
  const balanced = (depth: number): string =>
    depth ? `(${balanced(depth - 1)}+${balanced(depth - 1)})` : '1'
  for (const source of [
    `${'('.repeat(25)}1${')'.repeat(25)}`,
    `${'!'.repeat(24)}true`,
    balanced(7),
  ]) {
    expect(() => prepare(source, schema)).toThrow('limit')
  }
  const expand = prepare('record.full_name.toUpperCase().trim()', schema)
  expect(() => expand({ values: { record: { full_name: 'ß'.repeat(513) } } })).toThrow('limit')
  const count = 'COUNT(employees.lookupRecords({department_id:1}))'
  const provider = () => Array(100).fill({ department_id: 1 })
  expect(prepare(count, schema)({ values: {}, provider })).toBe(100)
  expect(() => prepare(count, schema)({ values: {}, provider: () => Array(101).fill({}) })).toThrow(
    'limit',
  )
  expect(() => prepare(Array(6).fill(count).join('+'), schema)({ values: {}, provider })).toThrow(
    'limit',
  )
})

test('numeric aggregates check every input and COUNT includes invalid values', () => {
  const sum = prepare('SUM(draft.enrolments,"durationSeconds")', schema)
  const count = prepare('COUNT(draft.enrolments)', schema)
  function draft(...items: Row['field'][]) {
    return {
      values: { draft: { enrolments: items.map<Row>((durationSeconds) => ({ durationSeconds })) } },
    }
  }
  expect(sum(draft())).toBeNull()
  expect(sum(draft(30600))).toBe(510 * 60)
  expect(sum(draft(-0))).toBe(0)
  expect(count(draft(60, 120, 'N/A', 180, null))).toBe(5)
  const min = prepare('MIN(draft.enrolments,"durationSeconds")', schema)
  const max = prepare('MAX(draft.enrolments,"durationSeconds")', schema)
  expect(min(draft(null, -2, -5))).toBe(-5)
  expect(max(draft(null, -5, -2))).toBe(-2)
  for (const evaluate of [sum, min, max]) {
    expect(() => evaluate(draft(60, 120, 'N/A', 180, null))).toThrow('invalid')
    expect(() => evaluate(draft(60, failed))).toThrow('calculation')
    expect(() => evaluate(draft(...Array(101).fill(1)))).toThrow('limit')
  }
  expect(() => sum(draft(Number.MAX_SAFE_INTEGER, 1, -1))).toThrow('calculation')
})

test('optional access and fallbacks distinguish explicit NULL from unavailable input', () => {
  const read = prepare('record?.id ?? 5', schema)
  expect(read({ values: { record: null } })).toBe(5)
  expect(() => read({ values: {} })).toThrow('unavailable')
  const lookup = prepare('employees.lookupOne({id:11}).full_name ?? "Missing"', schema)
  expect(() => lookup({ values: {} })).toThrow('unavailable')
  expect(() =>
    lookup({
      values: {},
      provider: () => {
        throw new Error('private data')
      },
    }),
  ).toThrow('unavailable')
  expect(() => lookup({ values: {}, provider: () => [{ id: 11 }] })).toThrow('unavailable')
  expect(() => lookup({ values: {}, provider: () => [{ full_name: 'secret' }] })).toThrow(
    'unavailable',
  )
})

test('declared length fields stay distinct from text length', () => {
  const expression = prepare('record.length.length + draft.department.length + value.length', {
    variables: {
      record: { length: 'string' },
      draft: { department: { one: { length: 'number' } } },
      value: 'string',
    },
  })
  expect(
    expression({
      values: { record: { length: 'ab' }, draft: { department: { length: 7 } }, value: 'x' },
    }),
  ).toBe(10)
})

test.each(policies)('policy: %s', (source, expected) => {
  expect(outcome(source, preparePolicy)).toEqual(expected)
})

test('policy binding rejects inactive operations before reading any inputs', () => {
  for (const expression of [
    'ISERROR(record.error)',
    'ISINVALID(record.invalid)',
    'ISBLANK(record.notes)',
    'employees.lookupOne({id:11}).id === 11',
    'record.full_name.includes("Ada")',
    'CHANGED("hours")',
    'INGROUP("owners")',
    'NOW() > 0',
    'record.id + 1 > 0',
  ])
    expect(() => preparePolicy(`true || (${expression})`, schema)).toThrow(ExpressionError)
})

test('two absent identities cannot satisfy guarded equality', () => {
  const match = preparePolicy(
    'record.employee_id !== null && record.employee_id === user.id',
    schema,
  )
  expect(match({ values: { record: { employee_id: null }, user: { id: null } } })).toBe(false)
})

test('a bound group check reads fresh trusted decisions on every evaluation', () => {
  const source = 'INGROUP("g1")'
  const check = preparePolicy(source, schema)
  expect(check(context)).toBe(true)
  expect(check({ ...context, memberships: { g1: false } })).toBe(false)
  expect(() => check({ values: { g1: true } })).toThrow('unavailable')
  expect(() => check({ values: {}, memberships: Object.create({ g1: true }) })).toThrow(
    'unavailable',
  )
  expect(() => check({ values: {}, memberships: JSON.parse('{"g1":1}') })).toThrow('invalid')
  expect(() => preparePolicy(source, { variables: {} })).toThrow('binding')
  expect(() => prepare(source, schema)).toThrow('binding')
})

test.each(pagePolicies)('page policy: %s', (source, expected) => {
  expect(pageOutcome(source)).toEqual(expected)
})

test.each(styles)('style: %s', (source, expected) => {
  expect(styleOutcome(source)).toBe(expected)
})

test('style conditions check every dependency before reading any value', () => {
  const match = prepareStyle('record.a > 0 || record.b > 0', { a: 'number', b: 'number' })
  const read = vi.fn(() => 1)
  expect(match((key) => key === 'a', read)).toBe(false)
  expect(
    match(() => {
      throw new Error('unavailable')
    }, read),
  ).toBe(false)
  expect(read).not.toHaveBeenCalled()
  expect(
    match(
      () => true,
      () => null,
    ),
  ).toBe(false)
})

test('style binding requires a Boolean result and declared record scalars', () => {
  for (const source of [
    'record.a',
    'true || draft.a > 0',
    'true || record.hidden > 0',
    'employees.exists({id:11})',
  ])
    expect(() => prepareStyle(source, { a: 'number' })).toThrow(ExpressionError)
})
