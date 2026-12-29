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
  const row = {
    key: '1',
    sample: 1234.56,
    title: 'Fire safety',
    startsOn: '2027-01-12',
    employee: 'Ada',
    durationSeconds: 30600,
    canEdit: true,
  }
  const reply = { v: 0, type: 'records', records: [row] }
  expect(fromHost.safeParse(reply).success).toBe(true)
  expect(fromHost.safeParse({ ...reply, records: [{ ...row, notes: 'private' }] }).success).toBe(
    false,
  )
  expect(fromHost.safeParse({ ...reply, records: Array(1001).fill(row) }).success).toBe(false)
})

test('duration updates accept only the scoped key and two positive whole-minute values', () => {
  const message = {
    v: 0,
    type: 'updateDuration',
    update: { key: '101', expectedSeconds: 28800, durationSeconds: 30600 },
  }
  expect(fromWidget.safeParse(message).success).toBe(true)
  for (const extra of [
    { group: 'technical' },
    { durationSeconds: 61 },
    { expectedSeconds: 0 },
    { minutes: 510 },
  ]) {
    expect(
      fromWidget.safeParse({ ...message, update: { ...message.update, ...extra } }).success,
    ).toBe(false)
  }
})

test('the record input carries only a nullable key and a positive revision', () => {
  const input = { v: 0, type: 'record', revision: 1, key: '101' }
  expect(fromHost.safeParse(input).success).toBe(true)
  expect(fromHost.safeParse({ ...input, key: null }).success).toBe(true)
  for (const extra of [
    { key: '-1' },
    { revision: 0 },
    { group: 'technical' },
    { title: 'Fire safety' },
  ]) {
    expect(fromHost.safeParse({ ...input, ...extra }).success).toBe(false)
    expect(fromWidget.safeParse({ ...input, type: 'queryRecord', ...extra }).success).toBe(false)
  }
  expect(fromWidget.safeParse({ ...input, type: 'queryRecord', key: null }).success).toBe(false)
  expect(fromWidget.safeParse({ v: 0, type: 'selectedRecord', key: null }).success).toBe(true)
})

test('unit replies require explicit completeness and cap the number of records', () => {
  const row = { key: '1', parentId: null, name: 'Root', type: 'National', staff: 10 }
  const reply = { v: 0, type: 'units' }
  expect(fromHost.safeParse({ ...reply, result: { rows: [row] } }).success).toBe(false)
  expect(
    fromHost.safeParse({ ...reply, result: { rows: Array(101).fill(row), complete: true } })
      .success,
  ).toBe(false)
  expect(
    fromWidget.safeParse({
      v: 0,
      type: 'updateStaff',
      update: { key: '1', expectedStaff: 10, staff: 5, parentId: '2' },
    }).success,
  ).toBe(false)
})
