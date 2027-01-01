import { preparePolicy } from '@nubbist/expressions'
import { expect, test, vi } from 'vitest'
import { allows } from '../src/access.js'

const managers = { type: 'group', id: 'managers' } as const
const employees = { type: 'group', id: 'employees' } as const
const groups = new Set([managers.id, employees.id])
const grant = { subject: managers, effect: 'allow' } as const
const deny = { subject: employees, effect: 'deny' } as const
const direct = { subject: { type: 'user', id: 'alice' }, effect: 'allow' } as const

test('only an applicable grant gives access, including for owners', () => {
  expect(allows('alice', groups, [])).toBe(false)
  expect(allows('alice', groups, [grant])).toBe(true)
  expect(allows('alice', new Set(), [direct])).toBe(true)
  expect(allows('bob', new Set(['owner']), [direct, grant])).toBe(false)
  const everyone = { ...grant, subject: { type: 'authenticated' } } as const
  expect(allows('', groups, [everyone])).toBe(false)
  expect(allows('bob', new Set(), [everyone])).toBe(true)
})

test('group denial wins in either order and changing membership takes effect immediately', () => {
  const current = new Set(['managers'])
  const rules = [grant, direct, deny]
  expect(allows('alice', current, rules)).toBe(true)
  current.add('employees')
  expect(allows('alice', current, rules)).toBe(false)
  expect(allows('alice', current, rules.toReversed())).toBe(false)
  current.delete('managers')
  expect(allows('alice', current, [grant])).toBe(false)
})

test('unrelated subjects cannot trigger predicate evaluation', () => {
  const condition = vi.fn(() => null)
  expect(
    allows('bob', new Set(['managers']), [
      grant,
      { ...deny, condition },
      { ...deny, subject: direct.subject, condition },
    ]),
  ).toBe(true)
  expect(condition).not.toHaveBeenCalled()
})

test.each([
  [5, true, false],
  [1, false, true],
  [null, false, false],
  ['N/A', false, false],
] as const)('combines policy results for department %s', (department, allowed, unblocked) => {
  const predicate = preparePolicy('record.department > 2', {
    variables: { record: { department: 'number' } },
  })
  const condition = () => predicate({ values: { record: { department } } })
  expect(allows('alice', groups, [{ ...grant, condition }])).toBe(allowed)
  expect(allows('alice', groups, [direct, { ...deny, condition }])).toBe(unblocked)
  expect(allows('alice', groups, [direct, { ...grant, condition }])).toBe(department !== 'N/A')
})

test('missing membership decisions fail closed even after a grant', () => {
  const predicate = preparePolicy('!INGROUP("reviewers")', {
    variables: {},
    approvedGroupIds: new Set(['reviewers']),
  })
  const condition = () => predicate({ values: {} })
  for (const rule of [grant, deny]) {
    expect(allows('alice', groups, [direct, { ...rule, condition }])).toBe(false)
  }
})
