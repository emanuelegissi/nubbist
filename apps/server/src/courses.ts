import { decodeCell, int64, text } from '@nubbist/contracts/codecs'
import type { CourseQuery, CourseWindow } from '@nubbist/contracts/query'
import { openManagedDocument } from './document.ts'

// Only disposable test servers supply this decision. No request can configure it.
export type TestCourseGrant = () => { userId: string; documentId: string } | undefined

const approved = {
  name: 'courses',
  sql: 'CREATE TABLE courses(id INTEGER PRIMARY KEY, title TEXT NOT NULL, private_notes TEXT)',
}

export function readCourses(directory: string, id: string, query: CourseQuery): CourseWindow {
  const db = openManagedDocument(directory, id, 'reopen', approved)
  try {
    const select = 'SELECT id, title FROM main.courses'
    const limit = query.limit + 1
    const records = query.after
      ? db.query(
          `${select} WHERE id > ? ORDER BY id LIMIT ?`,
          int64.encode(query.after[0].value),
          limit,
        )
      : db.query(`${select} ORDER BY id LIMIT ?`, limit)
    const more = records.length > query.limit
    const rows: CourseWindow['rows'] = records.slice(0, query.limit).map((record) => {
      const title = decodeCell(text, record.title)
      return {
        key: [{ column: 'id', type: 'integer', value: int64.decode(record.id) }],
        title: title.state === 'valid' ? title : { state: title.state },
      }
    })
    return {
      rows,
      complete: !query.after && !more,
      ...(more ? { next: rows[rows.length - 1].key } : {}),
    }
  } finally {
    db.close()
  }
}
