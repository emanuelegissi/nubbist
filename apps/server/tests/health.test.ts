import { expect, test } from 'vitest'
import { createServer } from '../src/server.js'

test('GET /api/health reports server availability', async ({ onTestFinished }) => {
  const app = createServer()
  onTestFinished(() => app.close())
  const response = await app.inject({ method: 'GET', url: '/api/health' })
  expect(response.statusCode).toBe(200)
  expect(response.headers['content-type']).toContain('application/json')
  expect(response.json()).toEqual({ status: 'ok' })
})

test('fixture routes only expose fixed course projections', async ({ onTestFinished }) => {
  const app = createServer()
  onTestFinished(() => app.close())
  const response = await app.inject('/api/fixtures/safety?group=technical')
  expect(response.json().map((row: { key: string }) => row.key)).toEqual(['101', '102', '103'])
  expect((await app.inject('/api/fixtures/employees')).statusCode).toBe(404)
})
