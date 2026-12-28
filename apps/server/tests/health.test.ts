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
