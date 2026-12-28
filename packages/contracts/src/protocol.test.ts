import { expect, test } from 'vitest'
import { fromHost, fromWidget, hello, manifest } from './index'

test('v0 requires an instance nonce, a known version and an exact envelope', () => {
  const message = { v: 0, type: 'hello', session: crypto.randomUUID() }
  expect(hello.safeParse(message).success).toBe(true)
  expect(hello.safeParse({ ...message, v: 1 }).success).toBe(false)
  expect(hello.safeParse({ ...message, session: '' }).success).toBe(false)
  expect(manifest.safeParse({ id: 'other', v: 0 }).success).toBe(false)
})

test.each([
  null,
  {},
  { v: 0, type: 'fetch' },
  { v: 1, type: 'query', query: 'courses' },
  { v: 0, type: 'query', query: 'courses', group: 'technical' },
  { v: 0, type: 'query', query: 'employees' },
  { v: 0, type: 'selectedRecord', key: 1 },
  { v: 0, type: 'selectedRecord', key: '123', instance: 'other' },
  { v: 0, type: 'records', records: [] },
])('rejects invalid widget message %j', (value) => {
  expect(fromWidget.safeParse(value).success).toBe(false)
})

test('host replies have a bounded, strict record projection', () => {
  const row = { key: '1', title: 'Fire safety', startsOn: '2027-01-12' }
  const reply = { v: 0, type: 'records', records: [row] }
  expect(fromHost.safeParse(reply).success).toBe(true)
  expect(fromHost.safeParse({ ...reply, records: [{ ...row, notes: 'private' }] }).success).toBe(
    false,
  )
  expect(fromHost.safeParse({ ...reply, records: Array(11).fill(row) }).success).toBe(false)
})
