import { readFileSync } from 'node:fs'
import { recordKey, staffUpdate, unit, unitLimit, unitResult } from '@nubbist/contracts'
import type { FastifyInstance } from 'fastify'
import { openDatabase } from './sqlite.ts'

const fixture = readFileSync(
  new URL('../../../examples/units/fixture.sql', import.meta.url),
  'utf8',
)
const projection =
  'SELECT CAST(id AS TEXT) AS key, CAST(parent_id AS TEXT) AS parentId, name, type, staff FROM units'

function project(row: Record<string, unknown>) {
  return unit.parse({ ...row, staff: typeof row.staff === 'bigint' ? Number(row.staff) : null })
}

// Every unit in this separate synthetic fixture is visible. Only staff is writable.
export function registerUnits(app: FastifyInstance, path: string) {
  const db = openDatabase(path)
  app.addHook('onClose', async () => db.close())
  if (!db.get("SELECT 1 FROM sqlite_schema WHERE name='units'")) {
    db.transaction(() => {
      db.exec(fixture)
    })
  }
  const route = '/api/fixtures/units'
  app.get(route, async (_, reply) => {
    reply.header('Cache-Control', 'no-store')
    const rows = db.all(`${projection} ORDER BY id LIMIT ?`, unitLimit + 1)
    const complete = rows.length <= unitLimit
    return unitResult.parse({ complete, rows: complete ? rows.map(project) : [] })
  })
  app.get<{ Params: { key: string } }>(`${route}/:key`, async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    const key = recordKey.safeParse(request.params.key)
    if (!key.success) return reply.code(400).send()
    const row = db.get(`${projection} WHERE id=?`, BigInt(key.data))
    if (!row) return reply.code(404).send()
    return project(row)
  })
  app.patch(route, async (request, reply) => {
    const parsed = staffUpdate.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send()
    const { key, expectedStaff, staff } = parsed.data
    const conflict = new Error('Unavailable or changed unit')
    try {
      db.transaction(() => {
        const result = db.run(
          'UPDATE units SET staff=? WHERE id=? AND staff=?',
          staff,
          BigInt(key),
          expectedStaff,
        )
        if (result.changes !== 1n) throw conflict
      })
      return reply.code(204).send()
    } catch (error) {
      return reply.code(error === conflict ? 409 : 500).send()
    }
  })
}
