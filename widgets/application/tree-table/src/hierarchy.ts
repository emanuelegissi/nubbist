import { type Unit, type UnitResult, unitLimit } from '@nubbist/contracts'

export type TreeRow = Unit & { depth: number; branch: boolean }

export function hierarchy({ rows, complete }: UnitResult) {
  if (!complete || rows.length > unitLimit) return 'limit'
  const keys = new Set(rows.map((row) => row.key))
  if (keys.size !== rows.length) return 'invalid'
  const children = new Map<string | null, Unit[]>()
  for (const row of rows) {
    if (row.parentId !== null && !keys.has(row.parentId)) return 'invalid'
    const siblings = children.get(row.parentId) ?? []
    siblings.push(row)
    children.set(row.parentId, siblings)
  }
  const ordered: TreeRow[] = []
  function visit(parent: string | null, depth: number) {
    for (const row of children.get(parent) ?? []) {
      ordered.push({ ...row, depth, branch: children.has(row.key) })
      visit(row.key, depth + 1)
    }
  }
  visit(null, 0)
  // With unique keys and one parent, any cycle is unreachable from all roots.
  return ordered.length === rows.length ? ordered : 'invalid'
}

export function branches(rows: TreeRow[], depth = Infinity) {
  return new Set(rows.filter((row) => row.branch && row.depth < depth).map((row) => row.key))
}

export function visibleRows(rows: TreeRow[], expanded: Set<string>) {
  const open = new Set<string>()
  return rows.filter((row) => {
    if (row.parentId !== null && !open.has(row.parentId)) return false
    if (expanded.has(row.key)) open.add(row.key)
    return true
  })
}
