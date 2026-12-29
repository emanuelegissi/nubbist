import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createServer } from '../src/server.js'
import { openDatabase } from '../src/sqlite.js'

const url = '/api/fixtures/safety'
const update = { key: '101', expectedSeconds: 28800, durationSeconds: 30600 }

test.each([
  [30600, 510n],
  [33300, 555n],
  [99000, 1650n],
] as const)('saves %s seconds in SQLite and reopens', async (durationSeconds, minutes) => {
  const dir = mkdtempSync(join(tmpdir(), 'nubbist-training-'))
  const path = join(dir, 'fixture.sqlite')
  try {
    const app = createServer(undefined, path)
    try {
      const result = await app.inject({
        method: 'PATCH',
        url,
        payload: { ...update, durationSeconds },
      })
      expect(result.statusCode).toBe(204)
    } finally {
      await app.close()
    }
    const db = openDatabase(path)
    try {
      expect(
        db.get('SELECT minutes FROM enrolments WHERE course_id=101 AND employee_id=11')?.minutes,
      ).toBe(minutes)
    } finally {
      db.close()
    }
    const reopened = createServer(undefined, path)
    try {
      expect((await reopened.inject(url)).json()[0].durationSeconds).toBe(durationSeconds)
    } finally {
      await reopened.close()
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('rejects invalid, stale, cross-scope and read-only writes without changing any record', async ({
  onTestFinished,
}) => {
  const app = createServer()
  onTestFinished(() => app.close())
  const before = await app.inject(url)
  const technical = await app.inject('/api/fixtures/technical')
  for (const [payload, status] of [
    [{ key: '101', expectedSeconds: 28800 }, 400],
    [{ ...update, employee: 22 }, 400],
    [{ ...update, key: '201', expectedSeconds: 21600 }, 403],
    [{ ...update, key: '103', expectedSeconds: 14400 }, 403],
    [{ ...update, expectedSeconds: 60 }, 409],
  ] as const) {
    expect((await app.inject({ method: 'PATCH', url, payload })).statusCode).toBe(status)
  }
  for (const durationSeconds of [0, -60, 61, 60.5, '60', null, 1e20]) {
    expect(
      (await app.inject({ method: 'PATCH', url, payload: { ...update, durationSeconds } }))
        .statusCode,
    ).toBe(400)
  }
  expect((await app.inject(url)).json()).toEqual(before.json())
  expect((await app.inject('/api/fixtures/technical')).json()).toEqual(technical.json())
  expect((await app.inject({ method: 'PATCH', url, payload: update })).statusCode).toBe(204)
})

test('the Card reads a single Safety enrolment without edit permissions', async () => {
  const app = createServer()
  try {
    const response = await app.inject(`${url}/102`)
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({
      key: '102',
      sample: 1234.56,
      title: 'First aid',
      employee: 'Ada Rossi',
      startsOn: '2027-02-08',
      durationSeconds: 30600,
    })
    for (const key of ['0', '101x', '-1', '0101', '1000000000']) {
      expect((await app.inject(`${url}/${key}`)).statusCode).toBe(400)
    }
    for (const key of ['201', '999']) {
      const denied = await app.inject(`${url}/${key}?group=technical`)
      expect(denied.statusCode).toBe(404)
      expect(denied.body).toBe('')
    }
  } finally {
    await app.close()
  }
})

test('sample changes are scoped, checked for conflicts and confined to this connection', async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'nubbist-sample-'))
  const path = join(dir, 'fixture.sqlite')
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const app = createServer(undefined, path)
  onTestFinished(() => app.close())
  const change = { key: '101', expectedSample: 1234.56, sample: -25.75 }
  const patch = async (extra: object) =>
    (await app.inject({ method: 'PATCH', url, payload: { ...change, ...extra } })).statusCode
  for (const sample of [1.234, '1,23', 1e12, null]) expect(await patch({ sample })).toBe(400)
  expect(await patch({ key: '103' })).toBe(403)
  expect(await patch({ key: '201' })).toBe(403)
  expect(await patch({ durationSeconds: 60 })).toBe(400)
  expect(await patch({})).toBe(204)
  expect(await patch({})).toBe(409)
  expect((await app.inject(`${url}/101`)).json()).toMatchObject({
    sample: -25.75,
    durationSeconds: 28800,
  })
  expect(await patch({ expectedSample: -25.75, sample: 0 })).toBe(204)
  expect((await app.inject(url)).json()[0].sample).toBe(0)
  const other = createServer(undefined, path)
  onTestFinished(() => other.close())
  expect((await other.inject(url)).json()[0].sample).toBe(1234.56)
})
