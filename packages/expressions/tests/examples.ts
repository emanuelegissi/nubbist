import {
  type Context,
  ExpressionError,
  failed,
  prepare,
  type Row,
  type Scalar,
  type Schema,
} from '@nubbist/expressions'

const enrolment = { course_id: 'number', employee_id: 'number', durationSeconds: 'number' } as const
export const schema = {
  variables: {
    value: 'number',
    record: {
      ...enrolment,
      id: 'number',
      full_name: 'string',
      department_id: 'number',
      notes: 'string',
      absent: 'number',
      invalid: 'number',
      error: 'number',
    },
    draft: {
      hours: 'number',
      department: { one: { name: 'string' } },
      enrolments: { many: enrolment },
    },
    newRecord: { title: 'string', starts_on: 'string', ends_on: 'string' },
    user: { id: 'number' },
  },
  entities: {
    employees: { id: 'number', department_id: 'number', full_name: 'string' },
    enrolments: enrolment,
  },
} as const satisfies Schema

const data: Record<string, readonly Row[]> = {
  employees: [
    { id: 11, department_id: 1, full_name: 'Ada Rossi' },
    { id: 12, department_id: 1, full_name: 'Lee' },
  ],
  enrolments: [
    { course_id: 101, employee_id: 11, durationSeconds: 30600 },
    { course_id: 101, employee_id: 12, durationSeconds: 900 },
    { course_id: 101, employee_id: null, durationSeconds: null },
    { course_id: 102, employee_id: 11, durationSeconds: 0 },
    { course_id: 103, employee_id: 12, durationSeconds: null },
    { course_id: 104, employee_id: 12, durationSeconds: 'N/A' },
  ],
}
export const context: Context = {
  values: {
    value: 0,
    record: {
      id: 101,
      course_id: 101,
      employee_id: 11,
      department_id: 1,
      full_name: '  Ada Rossi ',
      durationSeconds: 30600,
      notes: null,
      invalid: 'N/A',
      error: failed,
    },
    draft: {
      hours: null,
      department: null,
      enrolments: [{ durationSeconds: 30600 }, { durationSeconds: 900 }],
    },
    newRecord: { title: ' Fire safety ', starts_on: '2027-01-12', ends_on: '2027-01-13' },
    user: { id: 11 },
  },
  provider: (entity) => data[entity],
}

export const examples: [string, Scalar][] = [
  ['record.durationSeconds > DURATION(8, 0, 0)', true],
  ['TOTALHOURS(record.durationSeconds)', 8.5],
  ['TOTALMINUTES(DURATION(27,30,0))', 1650],
  ['TOTALHOURS(30600)', 8.5],
  ['DURATION(9,15,0)', 33300],
  ['DURATION(0,0,1)', 1],
  ['"a; (b), c".toUpperCase()', 'A; (B), C'],
  ['ROUND(1e-3,3)', 0.001],
  ['ROUND(12.34, 1)', 12.3],
  ['ROUND(-1.005,2)', -1.01],
  ['ROUND(2.675,2)', 2.68],
  ['ROUND(-2.5,0)', -3],
  ['1 + 6 * (4 - 2) / 3 % 3', 2],
  ['record.full_name.trim().toUpperCase()', 'ADA ROSSI'],
  ['newRecord.title.trim() + "!"', 'Fire safety!'],
  ['newRecord.ends_on >= newRecord.starts_on', true],
  ['user.id === record.employee_id', true],
  ['draft.department?.name ?? "Unassigned"', 'Unassigned'],
  ['record.notes?.trim() ?? "none"', 'none'],
  ['draft.hours === null || draft.hours > 0', true],
  ['value ?? 99', 0],
  ['false ?? true', false],
  ['(null ?? true) && false', false],
  ['false || (null ?? true)', true],
  ['"" ?? "x"', ''],
  ['null === null', true],
  ['null !== 0', true],
  ['null + 5', null],
  ['"Name " + null', null],
  ['null < 5', null],
  ['!null', null],
  ['null ? 1/0 : 1/0', null],
  ['true ? 4 : 1/0', 4],
  ['false && 1/0 > 0', false],
  ['true || record.absent > 1', true],
  ['1 ?? 1/0', 1],
  ['ISBLANK(" ")', false],
  ['ISBLANK(0)', false],
  ['ISBLANK(false)', false],
  ['ISBLANK("")', true],
  ['ISBLANK(null)', true],
  ['NULLIF("", "") ?? "empty"', 'empty'],
  ['NULLIF(record.full_name, "")', '  Ada Rossi '],
  ['NULLIF(value, 0)', null],
  ['NULLIF(false, true)', false],
  ['NULLIF(null, null)', null],
  ['NULLIF(record.notes, "")', null],
  ['NULLIF(0, null) + 1', 1],
  ['ROUND(null, 2)', null],
  ['ISNULL(null)', true],
  ['ISNULL("")', false],
  ['ROUND(null, 2)', null],
  ['employees.lookupOne({id: record.employee_id}).full_name', 'Ada Rossi'],
  ['employees.lookupOne({id:99})?.full_name ?? "Missing"', 'Missing'],
  ['employees.lookupOne({id:99}).full_name', null],
  ['COUNT(enrolments.lookupRecords({course_id:record.id}))', 3],
  ['SUM(enrolments.lookupRecords({course_id:record.id}), "durationSeconds") / 60', 525],
  ['COUNT(enrolments.lookupRecords({course_id:101,employee_id:12}))', 1],
  ['COUNT(enrolments.lookupRecords({employee_id:null}))', 1],
  ['COUNT(enrolments.lookupRecords({employee_id:draft.hours}))', 0],
  ['COUNT(enrolments.lookupRecords({course_id:999}))', 0],
  ['COUNT(enrolments.lookupRecords({course_id:104}))', 1],
  ['SUM(enrolments.lookupRecords({course_id:102}),"durationSeconds")', 0],
  ['SUM(enrolments.lookupRecords({course_id:103}),"durationSeconds")', null],
  ['SUM(enrolments.lookupRecords({course_id:999}),"durationSeconds")', null],
  ['SUM(draft.enrolments, "durationSeconds") / 60', 525],
  ['COUNT(draft.enrolments)>0', true],
]
for (const a of [true, false, null])
  for (const b of [true, false, null]) {
    examples.push([
      `${a} && ${b}`,
      a === false || b === false ? false : a === null || b === null ? null : true,
    ])
    examples.push([
      `${a} || ${b}`,
      a === true || b === true ? true : a === null || b === null ? null : false,
    ])
  }

export const errors = [
  ['employees.lookupOne({department_id:1}).full_name', 'ambiguous'],
  ['SUM(enrolments.lookupRecords({course_id:104}),"durationSeconds")', 'invalid'],
  ['record.absent ?? 0', 'unavailable'],
  ['record.error ?? 0', 'calculation'],
  ['NULLIF(1)', 'type'],
  ['NULLIF(1, 2, 3)', 'type'],
  ['true ? 1 : NULLIF(1, "1")', 'type'],
  ['NULLIF(record.notes, "") + 1', 'type'],
  ['NULLIF(null, record.absent)', 'unavailable'],
  ['NULLIF(record.invalid, 0)', 'invalid'],
  ['NULLIF(null, record.error)', 'calculation'],
  ['nullif(1, 1)', 'binding'],
  ['ISBLANK(1, 2)', 'type'],
  ['TOTALHOURS("1")', 'type'],
  ['ROUND(null, record.error)', 'calculation'],
  ['ISNULL(record.invalid)', 'invalid'],
  ['ISNULL(record.private_notes)', 'binding'],
  ['true ? 1 : unknown', 'binding'],
  ['true ? 1 : record["id"]', 'syntax'],
  ['true ? 1 : "1" - 2', 'type'],
  ['true ? 1 : 1 +', 'syntax'],
  ['1/0', 'calculation'],
  ['1%0', 'calculation'],
  ['DURATION(8,60,0)', 'calculation'],
  ['DURATION(-1,0,0)', 'calculation'],
  ['ROUND(1,1.5)', 'calculation'],
  ['TOTALMINUTES(0.5)', 'calculation'],
  ['1e-999', 'calculation'],
  ['1e500', 'calculation'],
  ['9007199254740991 + 1', 'calculation'],
  ['1 / 1e-320', 'calculation'],
  ['"x"'.repeat(350), 'limit'],
] as const

export function outcome(source: string) {
  try {
    return prepare(source, schema)(context)
  } catch (error) {
    if (error instanceof ExpressionError) return { error: error.code }
    throw error
  }
}
