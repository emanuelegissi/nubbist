import { randomUUID } from 'node:crypto'
import { administration } from './administration.ts'
import type { SchemaReport } from './inspection.ts'
import type { Home } from './sessions.ts'

export function isDocumentId(id: string) {
  return (
    typeof id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
  )
}

function documentId(id: string) {
  if (!isDocumentId(id)) throw new Error('Invalid document ID')
  return id
}

// Relative to the instance directory. Derivation performs no filesystem operation.
export function managedDocumentPath(id: string) {
  return `documents/${documentId(id)}.sqlite`
}

function documentName(value: string) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name === '.' || name === '..' || /[\\/\p{Cc}]/u.test(name))
    throw new Error('Invalid document name')
  return name
}

const columns = 'id, name, registered_at AS registeredAt, registered_by AS registeredBy, state'

function registration(row: NonNullable<ReturnType<Home['get']>>) {
  const { id, name, registeredAt, registeredBy, state } = row
  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    typeof registeredAt !== 'bigint' ||
    typeof registeredBy !== 'string' ||
    (state !== 'pending_review' && state !== 'active')
  )
    throw new Error('Invalid document registration')
  return { id: documentId(id), name, registeredAt, registeredBy, state } as const
}

// Only registration metadata is available here. There is no document connection.
export function documentRegistry(db: Home, token: string | undefined) {
  const admin = administration(db, token)
  return {
    create(value: string, imported?: { report: SchemaReport; prepare: (id: string) => undefined }) {
      admin.owner()
      const name = documentName(value)
      const id = randomUUID()
      if (imported) {
        if (db.get('SELECT 1 FROM documents WHERE id = ?', id)) throw new Error('document_exists')
        imported.prepare(id)
      }
      admin.write(imported ? 'document.import' : 'document.register', id, (actor, now) => {
        db.run(
          'INSERT INTO documents (id, name, registered_at, registered_by, inspection_json) VALUES (?, ?, ?, ?, ?)',
          id,
          name,
          now,
          actor,
          imported ? JSON.stringify(imported.report) : null,
        )
      })
      return id
    },

    report(id: string): SchemaReport | undefined {
      admin.owner()
      const json = db.get(
        'SELECT inspection_json FROM documents WHERE id = ?',
        documentId(id),
      )?.inspection_json
      if (typeof json === 'string') return JSON.parse(json)
    },

    list() {
      admin.owner()
      return db.all(`SELECT ${columns} FROM documents ORDER BY name, id`).map(registration)
    },

    get(id: string) {
      admin.owner()
      const row = db.get(`SELECT ${columns} FROM documents WHERE id = ?`, documentId(id))
      return row && registration(row)
    },

    rename(id: string, value: string) {
      admin.write('document.rename', id, () => {
        const row = db.get('SELECT name FROM documents WHERE id = ?', documentId(id))
        if (!row) throw new Error('Document not found')
        const name = documentName(value)
        if (row.name === name) return false
        db.run('UPDATE documents SET name = ? WHERE id = ?', name, id)
      })
    },
  }
}
