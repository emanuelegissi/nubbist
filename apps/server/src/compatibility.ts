import type { SQLOutputValue } from 'node:sqlite'
import { type CellState, decodeCell, type FieldCodec } from '@nubbist/contracts/codecs'
import type { SchemaReport } from './inspection.ts'

type Column = SchemaReport['sources'][number]['columns'][number]

// Decisions belong to the server. Never accept this projection from a request.
type Cell = {
  readable?: boolean
  example?: boolean
  diagnostics?: boolean
  stored: SQLOutputValue
}

type Scan<T> = {
  readable?: boolean
  count?: boolean
  column: Pick<Column, 'name' | 'declaredType' | 'affinity' | 'nullable'>
  mapping: string
  codec: FieldCodec<unknown, T>
  display: (value: T) => string
  cells: Iterable<Cell>
  complete: boolean
  limit: number
}

type Example = {
  state: CellState<unknown>['state']
  displayed?: string
  reason?: string
  stored?: ReturnType<typeof describe>
}

function preview(value: string) {
  // Avoid copying a large value or splitting a surrogate pair at the boundary.
  return value.length <= 80 ? value : `${value.slice(0, 79).replace(/[\uD800-\uDBFF]$/, '')}…`
}

function describe(value: SQLOutputValue) {
  if (value === null) return { storage: 'NULL' }
  if (value instanceof Uint8Array) return { storage: 'BLOB', byteLength: value.byteLength }
  if (typeof value === 'string') return { storage: 'TEXT', preview: preview(value) }
  return { storage: typeof value === 'bigint' ? 'INTEGER' : 'REAL', preview: String(value) }
}

// Scan one field of a synthetic projection. The completeness flag refers only
// to the authorized input, never to the size of the underlying table.
export function scanCompatibility<T>(scan: Scan<T>) {
  if (scan.readable !== true || scan.count !== true) return undefined
  if (!Number.isSafeInteger(scan.limit) || scan.limit < 1)
    throw new RangeError('invalid_scan_limit')
  const { name, declaredType, affinity, nullable } = scan.column
  const counts = { valid: 0, null: 0, invalid: 0, error: 0 }
  const examples: Example[] = []
  let scanned = 0
  let partial = scan.complete !== true
  for (const cell of scan.cells) {
    if (cell.readable !== true) continue
    if (scanned === scan.limit) {
      partial = true
      break
    }
    const stored = cell.stored
    const result = decodeCell(scan.codec, stored)
    counts[result.state]++
    scanned++
    if (cell.example !== true || examples.length >= 5) continue
    const example: Example = { state: result.state }
    if (result.state === 'valid') {
      try {
        example.displayed = preview(scan.display(result.value))
      } catch {
        // A presentation failure cannot change the storage classification.
        if (cell.diagnostics === true) example.reason = 'display_failed'
      }
    }
    if (cell.diagnostics === true) {
      example.stored = describe(stored)
      if (result.state === 'invalid') example.reason = result.reason
      if (result.state === 'error') example.reason = result.message
    }
    examples.push(example)
  }
  return {
    column: { name, declaredType, affinity, nullable },
    mapping: scan.mapping,
    partial,
    scanned,
    counts,
    examples,
  }
}
