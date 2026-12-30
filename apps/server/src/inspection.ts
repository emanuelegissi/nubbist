import { openStagedSnapshot, type Staged } from './snapshots.ts'

type Database = ReturnType<typeof openStagedSnapshot>
type Row = ReturnType<Database['all']>[number]
export type Compatibility =
  'potentially_editable' | 'read_only' | 'requires_mapping' | 'unsupported'
export type Diagnostic =
  | {
      code:
        | 'view'
        | 'missing_primary_key'
        | 'nullable_primary_key'
        | 'unsupported_identity'
        | 'unsupported_source'
        | 'columns_unavailable'
    }
  | { code: 'untyped_column' | 'strict_any' | 'hidden_column' | 'generated_column'; column: string }
  | { code: 'reserved_name'; kind: string; name: string }
  | { code: 'trigger_review'; trigger: string }
  | { code: 'ambiguous_relationship' | 'referential_action_review'; foreignKey: number }

type Affinity = 'INTEGER' | 'TEXT' | 'BLOB' | 'REAL' | 'NUMERIC' | 'NONE'

function affinity(type: string, strict: boolean): Affinity {
  const name = type.toUpperCase()
  if (strict && name === 'ANY') return 'NONE'
  if (name.includes('INT')) return 'INTEGER'
  if (/CHAR|CLOB|TEXT/.test(name)) return 'TEXT'
  if (!name || name.includes('BLOB')) return 'BLOB'
  if (/REAL|FLOA|DOUB/.test(name)) return 'REAL'
  return 'NUMERIC'
}

export function isReservedName(name: string) {
  return /^_nubbist_/i.test(name)
}

// PRAGMA arguments do not support bind parameters. Quote a single SQL literal,
// including embedded apostrophes, and always qualify the main database.
export function schemaPragma(
  db: Database,
  kind: 'table_xinfo' | 'index_list' | 'index_xinfo' | 'foreign_key_list',
  name: string,
) {
  return db.all(`PRAGMA main.${kind}('${name.replaceAll("'", "''")}')`)
}

function textOrNull(value: Row[string]) {
  return value === null ? null : String(value)
}

function byName(a: { name: string }, b: { name: string }) {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

function indexesFor(db: Database, table: string, definitions: Map<string, string | null>) {
  return schemaPragma(db, 'index_list', table)
    .map((index) => {
      const name = String(index.name)
      const terms = schemaPragma(db, 'index_xinfo', name)
        .map((term) => ({
          sequence: Number(term.seqno),
          column: textOrNull(term.name),
          kind:
            term.cid === -2n
              ? ('expression' as const)
              : term.cid === -1n
                ? ('rowid' as const)
                : ('column' as const),
          key: term.key === 1n,
          descending: term.desc === 1n,
          collation: textOrNull(term.coll),
        }))
        .sort((a, b) => a.sequence - b.sequence)
      return {
        name,
        sql: definitions.get(name) ?? null,
        unique: index.unique === 1n,
        partial: index.partial === 1n,
        origin:
          index.origin === 'pk'
            ? ('primary_key' as const)
            : index.origin === 'u'
              ? ('unique_constraint' as const)
              : ('index' as const),
        terms,
      }
    })
    .sort(byName)
}

function columnInfo(row: Row, strict: boolean, integerAlias: boolean) {
  const declaredType = String(row.type)
  const primaryKeyPosition = Number(row.pk)
  const generated =
    row.hidden === 2n ? ('virtual' as const) : row.hidden === 3n ? ('stored' as const) : null
  const hidden = row.hidden === 1n
  return {
    name: String(row.name),
    declaredType,
    affinity: affinity(declaredType, strict),
    nullable: row.notnull === 0n && !(integerAlias && primaryKeyPosition === 1),
    defaultSql: textOrNull(row.dflt_value),
    primaryKeyPosition,
    generated,
    hidden,
    requiresMapping: !declaredType || (strict && declaredType.toUpperCase() === 'ANY'),
  }
}

function describe(
  db: Database,
  table: Row,
  definitions: Map<string, string | null>,
  triggers: { name: string; sql: string }[],
) {
  const name = String(table.name)
  const kind = String(table.type)
  const strict = table.strict === 1n
  const withoutRowid = table.wr === 1n
  const diagnostics: Diagnostic[] = []
  const indexes = indexesFor(db, name, definitions)
  let rows: Row[] = []
  try {
    rows = schemaPragma(db, 'table_xinfo', name)
  } catch (error) {
    // A view can reference a missing source. Do not query it to infer a shape.
    if (kind !== 'view' && kind !== 'virtual') throw error
  }
  if (!rows.length) diagnostics.push({ code: 'columns_unavailable' })
  // A true INTEGER PRIMARY KEY has no separate PK index. Inline DESC does.
  const keyRows = rows.filter((row) => row.pk !== 0n)
  const integerAlias =
    kind === 'table' &&
    !withoutRowid &&
    keyRows.length === 1 &&
    String(keyRows[0].type).toUpperCase() === 'INTEGER' &&
    !indexes.some((index) => index.origin === 'primary_key')
  const columns = rows.map((row) => columnInfo(row, strict, integerAlias))
  const key = columns
    .filter((column) => column.primaryKeyPosition > 0)
    .sort((a, b) => a.primaryKeyPosition - b.primaryKeyPosition)
  function checkName(kind: string, name: string) {
    if (isReservedName(name)) diagnostics.push({ code: 'reserved_name', kind, name })
  }
  checkName(kind, name)
  for (const index of indexes) checkName('index', index.name)
  for (const trigger of triggers) {
    checkName('trigger', trigger.name)
    diagnostics.push({ code: 'trigger_review', trigger: trigger.name })
  }
  for (const column of columns) {
    checkName('column', column.name)
    if (column.hidden) diagnostics.push({ code: 'hidden_column', column: column.name })
    else if (column.requiresMapping)
      diagnostics.push({
        code: column.declaredType ? 'strict_any' : 'untyped_column',
        column: column.name,
      })
    if (column.generated) diagnostics.push({ code: 'generated_column', column: column.name })
  }
  if (kind === 'view') diagnostics.push({ code: 'view' })
  else if (kind !== 'table') diagnostics.push({ code: 'unsupported_source' })
  else if (!key.length) diagnostics.push({ code: 'missing_primary_key' })
  const nullable = key.some((column) => column.nullable)
  if (nullable) diagnostics.push({ code: 'nullable_primary_key' })
  const unsupportedKey = key.some(
    (column) => column.hidden || column.generated || !['INTEGER', 'TEXT'].includes(column.affinity),
  )
  if (unsupportedKey) diagnostics.push({ code: 'unsupported_identity' })
  let compatibility: Compatibility
  if (
    !rows.length ||
    !['table', 'view'].includes(kind) ||
    diagnostics.some((d) => d.code === 'reserved_name')
  )
    compatibility = 'unsupported'
  else if (kind === 'view' || !key.length || nullable) compatibility = 'read_only'
  else if (unsupportedKey || columns.some((c) => c.requiresMapping))
    compatibility = 'requires_mapping'
  else compatibility = 'potentially_editable'
  return {
    name,
    kind,
    sql: definitions.get(name) ?? null,
    strict,
    withoutRowid,
    compatibility,
    primaryKey: key.map((c) => c.name),
    columns: columns
      .filter((c) => !c.hidden)
      .map((c) => ({
        ...c,
        writable: compatibility === 'potentially_editable' && !c.generated && !c.primaryKeyPosition,
      })),
    hiddenColumns: columns.filter((c) => c.hidden).map((c) => ({ ...c, writable: false })),
    indexes,
    triggers,
    diagnostics,
  }
}

// SQLite identifier matching folds ASCII only.
function fold(name: string) {
  return name.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
}

function relationships(
  db: Database,
  source: ReturnType<typeof describe>,
  parents: Map<string, ReturnType<typeof describe>>,
) {
  const groups = new Map<number, Row[]>()
  for (const row of schemaPragma(db, 'foreign_key_list', source.name)) {
    const id = Number(row.id)
    const group = groups.get(id) ?? []
    group.push(row)
    groups.set(id, group)
  }
  const keys = [...groups]
    .sort(([a], [b]) => a - b)
    .map(([id, rows]) => {
      const table = String(rows[0].table)
      const parent = parents.get(fold(table))
      const columns = rows
        .sort((a, b) => Number(a.seq) - Number(b.seq))
        .map((row, i) => ({
          from: String(row.from),
          to: row.to === null ? (parent?.primaryKey[i] ?? null) : String(row.to),
        }))
      return {
        id,
        table,
        columns,
        onUpdate: String(rows[0].on_update),
        onDelete: String(rows[0].on_delete),
        match: String(rows[0].match),
      }
    })
  // Multiple paths to the same parent or overlapping child fields need review.
  const targets = new Map<string, number>()
  const fields = new Map<string, number>()
  for (const key of keys) {
    const target = fold(key.table)
    targets.set(target, (targets.get(target) ?? 0) + 1)
    for (const { from } of key.columns) {
      const field = fold(from)
      fields.set(field, (fields.get(field) ?? 0) + 1)
    }
  }
  for (const key of keys) {
    const target = fold(key.table)
    const parent = parents.get(target)
    const ambiguous =
      targets.get(target) !== 1 ||
      key.columns.some(
        ({ from, to }) =>
          fields.get(fold(from)) !== 1 ||
          to === null ||
          !parent?.columns.some((c) => fold(c.name) === fold(to)),
      )
    if (ambiguous) source.diagnostics.push({ code: 'ambiguous_relationship', foreignKey: key.id })
    if (
      [key.onDelete, key.onUpdate].some((action) =>
        ['CASCADE', 'SET NULL', 'SET DEFAULT'].includes(action),
      )
    )
      source.diagnostics.push({ code: 'referential_action_review', foreignKey: key.id })
  }
  return keys
}

export function inspectSchema(snapshot: Staged) {
  const db = openStagedSnapshot(snapshot)
  try {
    const schema = db.all(
      'SELECT type, name, tbl_name, sql FROM main.sqlite_schema ORDER BY type, name',
    )
    const definitions = new Map<string, string | null>()
    const triggers = new Map<string, { name: string; sql: string }[]>()
    for (const row of schema) {
      const name = String(row.name)
      if (row.type === 'trigger') {
        const owner = fold(String(row.tbl_name))
        const entries = triggers.get(owner) ?? []
        entries.push({ name, sql: String(row.sql) })
        triggers.set(owner, entries)
      } else definitions.set(name, textOrNull(row.sql))
    }
    const sources = db
      .all('PRAGMA main.table_list')
      .filter((row) => !/^sqlite_/i.test(String(row.name)))
      .map((table) => {
        return describe(db, table, definitions, triggers.get(fold(String(table.name))) ?? [])
      })
      .sort(byName)
    const parents = new Map(sources.map((source) => [fold(source.name), source]))
    return {
      sources: sources.map((source) => ({
        ...source,
        foreignKeys: relationships(db, source, parents),
      })),
    }
  } finally {
    db.close()
  }
}

export type SchemaReport = ReturnType<typeof inspectSchema>
