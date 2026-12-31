import { isDeepStrictEqual } from 'node:util'
import type { SchemaReport } from './inspection.ts'

type Source = SchemaReport['sources'][number]
export type FieldBinding = {
  fieldId: string
  source: string
  column: string
  // Include all storage settings, such as scale, unit and Boolean tokens.
  mapping: { codec: string; [setting: string]: unknown }
}

function sources(report: SchemaReport) {
  const index = new Map<string, Source>()
  for (const source of report.sources) {
    if (
      index.has(source.name) ||
      new Set(source.columns.map((c) => c.name)).size !== source.columns.length
    )
      throw new Error('ambiguous_schema')
    index.set(source.name, source)
  }
  return index
}

function bindings(fields: readonly FieldBinding[]) {
  const index = new Map<string, FieldBinding>()
  for (const field of fields) {
    if (!field.fieldId || !field.mapping.codec || index.has(field.fieldId))
      throw new Error('invalid_binding')
    index.set(field.fieldId, field)
  }
  return index
}

// Compare server-owned snapshots for ONE document, entity grant and operation.
// This is a review result. It cannot grant access or update a saved baseline.
export function compareSchema(
  previous: SchemaReport,
  current: SchemaReport,
  approved: readonly FieldBinding[],
  proposed: readonly FieldBinding[],
) {
  const before = sources(previous)
  const after = sources(current)
  const oldFields = bindings(approved)
  const newFields = bindings(proposed)
  const changed = new Set<string>()
  const changes = []
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(name)
    const next = after.get(name)
    if (isDeepStrictEqual(old, next)) continue
    changed.add(name)
    const from = new Map(old?.columns.map((c) => [c.name, c]))
    const to = new Map(next?.columns.map((c) => [c.name, c]))
    changes.push({
      source: name,
      kind: !old ? 'added' : !next ? 'removed' : 'changed',
      added: [...to.keys()].filter((key) => !from.has(key)),
      removed: [...from.keys()].filter((key) => !to.has(key)),
      modified: [...to.keys()].filter(
        (key) => from.has(key) && !isDeepStrictEqual(from.get(key), to.get(key)),
      ),
    })
  }
  function status(field: FieldBinding) {
    const source = after.get(field.source)
    if (!source?.columns.some((column) => column.name === field.column)) return 'missing'
    if (!source.sql || source.compatibility === 'unsupported') return 'unsupported'
    const prior = oldFields.get(field.fieldId)
    if (!prior) return 'unapproved'
    if (!isDeepStrictEqual(prior, field)) return 'remapped'
    // SQL changes can alter a generated expression without changing table_xinfo.
    // The inspector does not resolve view dependencies, so review views on any change.
    if (changed.has(field.source) || (source.kind === 'view' && changed.size)) return 'review'
    return 'unchanged'
  }
  const fields = proposed.map((field) => ({ fieldId: field.fieldId, status: status(field) }))
  return {
    changes,
    fields,
    removedFields: approved
      .filter((field) => !newFields.has(field.fieldId))
      .map((field) => field.fieldId),
    retained: fields.filter((field) => field.status === 'unchanged').map((field) => field.fieldId),
  }
}
