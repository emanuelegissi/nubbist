import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createServer } from '../src/server.js'
import { openDatabase } from '../src/sqlite.js'

const url = '/api/fixtures/units'
test('units expose a bounded projection and only allow checked staff writes', async () => {
  const app = createServer()
  try {
    const result = (await app.inject(url)).json()
    expect(result.complete).toBe(true)
    expect(result.rows).toHaveLength(11)
    const station = { key: '4', name: 'Centrale', parentId: '3', type: 'Station', staff: 35 }
    expect(result.rows[3]).toEqual(station)
    const edit = { key: '4', expectedStaff: 35, staff: 0 }
    const patch = async (payload: object) =>
      (await app.inject({ method: 'PATCH', url, payload })).statusCode
    for (const extra of [
      { parentId: '1' },
      { parent_id: null },
      { name: 'test' },
      { staff: -1 },
      { staff: 1.5 },
      { staff: '55' },
      { key: '04' },
    ]) {
      expect(await patch({ ...edit, ...extra })).toBe(400)
    }
    expect(await patch(edit)).toBe(204)
    expect(await patch({ ...edit, staff: 40 })).toBe(409)
    expect((await app.inject(`${url}/4`)).json()).toEqual({ ...station, staff: 0 })
    expect((await app.inject(`${url}/101`)).statusCode).toBe(404)
    expect((await app.inject(`${url}/abc`)).statusCode).toBe(400)
  } finally {
    await app.close()
  }
})
test('unit storage enforces its self reference and withholds an oversized hierarchy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nubbist-units-'))
  const file = join(dir, 'units.sqlite')
  const app = createServer(undefined, ':memory:', file)
  const db = openDatabase(file)
  try {
    expect(() => db.exec('UPDATE units SET parent_id=999 WHERE id=2')).toThrow()
    db.transaction(() => {
      for (let id = 12; id <= 100; id++)
        db.run("INSERT INTO units(id,name,type) VALUES (?,'Test','Unit')", id)
    })
    expect((await app.inject(url)).json().rows).toHaveLength(100)
    db.exec("INSERT INTO units(id,name,type) VALUES (101,'Test','Unit')")
    expect((await app.inject(url)).json()).toEqual({ complete: false, rows: [] })
  } finally {
    db.close()
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
