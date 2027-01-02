import { lstatSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { SQLInputValue } from 'node:sqlite'
import { isReservedName, schemaPragma } from './inspection.ts'
import { managedDocumentPath } from './registry.ts'
import { openDatabase, constants as sqlite } from './sqlite.ts'

type Database = ReturnType<typeof openDatabase>
type Statement = { sql: string; values?: SQLInputValue[]; requireOne?: boolean }
const settings = '_nubbist_settings'
const settingsSql = `CREATE TABLE _nubbist_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  document_id TEXT NOT NULL,
  format_version INTEGER NOT NULL CHECK (format_version > 0)
) STRICT`

// Append only. The settings row versions metadata independently of the business file.
const migrations = [
  (db: Database, id: string) => {
    db.exec(settingsSql)
    db.run('INSERT INTO main._nubbist_settings VALUES (1, ?, 1)', id)
  },
]

type ExpectedTable = { name: string; sql: string }

function metadata(db: Database, id: string, initialize: boolean, expected?: ExpectedTable) {
  const objects = db.all('SELECT type, name, tbl_name, sql FROM main.sqlite_schema')
  if (
    expected &&
    !objects.some(
      (row) => row.type === 'table' && row.name === expected.name && row.sql === expected.sql,
    )
  )
    throw new Error('schema_changed')
  let version = 0
  for (const row of objects) {
    if (!isReservedName(String(row.name)) && !isReservedName(String(row.tbl_name))) continue
    if (initialize || row.name !== settings || row.type !== 'table')
      throw new Error('reserved_name')
    if (row.sql !== settingsSql) throw new Error('invalid_metadata')
    const rows = db.all('SELECT id, document_id, format_version FROM main._nubbist_settings')
    if (rows.length !== 1 || rows[0].id !== 1n || rows[0].document_id !== id)
      throw new Error('invalid_metadata')
    const stored = rows[0].format_version
    if (typeof stored !== 'bigint' || stored < 1n || stored > migrations.length)
      throw new Error('unsupported_metadata_version')
    version = Number(stored)
  }
  if (!initialize && !version) throw new Error('missing_metadata')
  for (; version < migrations.length; version++) migrations[version](db, id)
}

function requireDenial(db: Database, sql: string) {
  try {
    db.get(sql)
  } catch (error) {
    if ((error as { errcode?: number }).errcode === 23) return // SQLITE_AUTH
    throw error
  }
  throw new Error('metadata_policy_failed')
}

const functions = new Set([
  'abs',
  'avg',
  'coalesce',
  'count',
  'ifnull',
  'length',
  'lower',
  'max',
  'min',
  'nullif',
  'round',
  'substr',
  'sum',
  'total',
  'trim',
  'upper',
  'like',
  'glob',
  'date',
  'datetime',
  'strftime',
])

// Business SQL is internal. Only this factory opens an existing private managed copy.
// Recovery uses the same reopen path and must never bootstrap missing metadata.
export function openManagedDocument(
  instanceDirectory: string,
  id: string,
  mode: 'initialize' | 'reopen' = 'reopen',
  expected?: ExpectedTable,
) {
  const path = join(instanceDirectory, managedDocumentPath(id))
  const file = lstatSync(path)
  if (!lstatSync(dirname(path)).isDirectory() || !file.isFile() || file.nlink !== 1 || !file.size)
    throw new Error('invalid_document_file')

  const db = openDatabase(path, 'managed')
  const sources = new Set<string>()
  let phase: 'setup' | 'idle' | 'read' | 'write' = 'idle'
  try {
    db.setAuthorizer((action, object, detail, database, source) => {
      if (source && isReservedName(source)) return sqlite.SQLITE_DENY
      // Only fixed, direct setup statements get maintenance privileges. Never
      // extend them to programs compiled from a business view or trigger.
      if (phase === 'setup' && source === null && database === 'main') {
        if (
          action === sqlite.SQLITE_PRAGMA &&
          (object === 'table_list' || object === 'table_xinfo')
        )
          return sqlite.SQLITE_OK
        if (object === 'sqlite_master' || object === settings) {
          if (
            action === sqlite.SQLITE_READ ||
            action === sqlite.SQLITE_INSERT ||
            action === sqlite.SQLITE_UPDATE ||
            action === sqlite.SQLITE_CREATE_TABLE
          )
            return sqlite.SQLITE_OK
        }
      }
      if ((phase === 'idle' || phase === 'setup') && action === sqlite.SQLITE_TRANSACTION)
        return sqlite.SQLITE_OK
      if (action === sqlite.SQLITE_SELECT || action === sqlite.SQLITE_RECURSIVE)
        return sqlite.SQLITE_OK
      if (action === sqlite.SQLITE_FUNCTION && detail && functions.has(detail.toLowerCase()))
        return sqlite.SQLITE_OK
      const write =
        action === sqlite.SQLITE_INSERT ||
        action === sqlite.SQLITE_DELETE ||
        action === sqlite.SQLITE_UPDATE
      if (action !== sqlite.SQLITE_READ && !(phase === 'write' && write)) return sqlite.SQLITE_DENY
      // A column-free read such as COUNT(*) can omit the database name.
      const tableOnly = action === sqlite.SQLITE_READ && detail === '' && database === null
      if (
        (database !== 'main' && !tableOnly) ||
        object === null ||
        isReservedName(object) ||
        (detail && isReservedName(detail)) ||
        !sources.has(object)
      )
        return sqlite.SQLITE_DENY
      return sqlite.SQLITE_OK
    })

    requireDenial(db, 'SELECT name FROM main.sqlite_schema')
    db.transaction(() => {
      phase = 'setup'
      metadata(db, id, mode === 'initialize', expected)
      for (const row of db.all('PRAGMA main.table_list')) {
        const name = String(row.name)
        if (name === settings || /^sqlite_/i.test(name)) continue
        for (const column of schemaPragma(db, 'table_xinfo', name)) {
          if (isReservedName(String(column.name))) throw new Error('reserved_name')
        }
        if (row.type === 'table' || row.type === 'view') sources.add(name)
      }
      // Verify actual enforcement before committing, including on recovery.
      phase = 'idle'
      requireDenial(db, 'SELECT document_id FROM main._nubbist_settings')
    })
  } catch (error) {
    db.close()
    throw error
  }

  return {
    close: db.close,
    query(sql: string, ...values: SQLInputValue[]) {
      phase = 'read'
      try {
        return db.all(sql, ...values)
      } finally {
        phase = 'idle'
      }
    },
    write(statements: readonly Statement[]) {
      db.transaction(() => {
        phase = 'write'
        try {
          for (const { sql, values, requireOne } of statements) {
            const { changes } = db.run(sql, ...(values ?? []))
            if (requireOne && changes !== 1n) throw new Error('unexpected_row_count')
          }
        } finally {
          phase = 'idle'
        }
      })
    },
  }
}
