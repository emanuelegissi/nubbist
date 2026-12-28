import type { Unit } from '@nubbist/contracts'
import { expect, test } from 'vitest'
import { branches, hierarchy, visibleRows } from './hierarchy'

function row(key: string, parentId: string | null = null): Unit {
  return { key, parentId, name: key, staff: 0, type: 'Unit' }
}
const rows = [
  row('3', '2'),
  row('1'),
  row('2', '1'),
  row('5'),
  row('4', '1'),
  row('6', '3'),
  row('7', '5'),
]

test('multiple roots and out-of-order parents produce stable depth-first sibling order', () => {
  const result = hierarchy({ rows, complete: true })
  if (typeof result === 'string') throw new Error(result)
  expect(result.map((r) => [r.key, r.depth])).toEqual([
    ['1', 0],
    ['2', 1],
    ['3', 2],
    ['6', 3],
    ['4', 1],
    ['5', 0],
    ['7', 1],
  ])
  const open = branches(result, 2)
  const visible = () => visibleRows(result, open).map((r) => r.key)
  expect(visible()).toEqual(['1', '2', '3', '4', '5', '7'])
  open.add('3')
  expect(visible()).toEqual(['1', '2', '3', '6', '4', '5', '7'])
  open.delete('1')
  expect(visible()).toEqual(['1', '5', '7'])
  open.clear()
  expect(visible()).toEqual(['1', '5'])
  expect(visibleRows(result, branches(result))).toEqual(result)
})

test('rejects missing parents, duplicate keys and cycles even outside rooted components', () => {
  for (const bad of [
    [row('1', '2')],
    [row('1'), row('1')],
    [row('1', '1')],
    [row('1'), row('2', '3'), row('3', '2')],
  ]) {
    expect(hierarchy({ rows: bad, complete: true })).toBe('invalid')
  }
})
test('requires a complete set of at most 100 records', () => {
  expect(hierarchy({ rows, complete: false })).toBe('limit')
  const hundred = Array.from({ length: 100 }, (_, i) => row(String(i + 1)))
  expect(hierarchy({ rows: hundred, complete: true })).toHaveLength(100)
  expect(hierarchy({ rows: [...hundred, row('101')], complete: true })).toBe('limit')
})
