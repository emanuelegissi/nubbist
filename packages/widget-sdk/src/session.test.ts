import { expect, test, vi } from 'vitest'
import { connect } from './session'

const session = crypto.randomUUID()
const init = {
  v: 0,
  type: 'init',
  session,
  config: { group: 'safety' },
  i18n: { language: 'en', locale: 'en-US', timeZone: 'Europe/Rome' },
}

function open() {
  const { port1, port2 } = new MessageChannel()
  const ready = connect(port1, session, vi.fn())
  return { host: port2, ready }
}

test('initializes on the private port and rejects the pending query on disposal', async () => {
  const { host, ready } = open()
  const received = Promise.withResolvers<unknown>()
  host.onmessage = (event) => received.resolve(event.data)
  host.postMessage(init)
  const sdk = await ready
  expect(await received.promise).toEqual({ v: 0, type: 'ready', session })
  expect(sdk.config).toEqual(init.config)
  const request = sdk.queryCourses()
  await expect(sdk.queryCourses()).rejects.toThrow()
  sdk.dispose()
  sdk.dispose()
  await expect(request).rejects.toThrow('closed')
  host.close()
})

test.each([
  { ...init, session: crypto.randomUUID() },
  { v: 0, type: 'records', records: [] },
  null,
])('rejects unexpected handshake %j', async (message) => {
  const { host, ready } = open()
  host.postMessage(message)
  await expect(ready).rejects.toThrow('closed')
  host.close()
})

test('a duplicate initialization revokes the active session', async () => {
  const { host, ready } = open()
  host.postMessage(init)
  const sdk = await ready
  host.postMessage(init)
  await expect(sdk.queryCourses()).rejects.toThrow('closed')
  host.close()
})

test('initialization times out without a reply', async () => {
  vi.useFakeTimers()
  try {
    const { host, ready } = open()
    vi.advanceTimersByTime(5000)
    await expect(ready).rejects.toThrow('closed')
    host.close()
  } finally {
    vi.useRealTimers()
  }
})

test('allows one duration update at a time and settles an interrupted save', async () => {
  const { host, ready } = open()
  host.postMessage(init)
  const sdk = await ready
  const update = { key: '101', expectedSeconds: 28800, durationSeconds: 30600 }
  expect(await sdk.updateDuration(update)).toBe(false)
  const rows = sdk.queryCourses()
  host.postMessage({ v: 0, type: 'records', records: [] })
  await rows
  const first = sdk.updateDuration(update)
  expect(await sdk.updateDuration(update)).toBe(false)
  host.postMessage({ v: 0, type: 'durationResult', ok: true })
  expect(await first).toBe(true)
  const interrupted = sdk.updateDuration(update)
  sdk.dispose()
  expect(await interrupted).toBe(false)
  host.close()
})

test('Card initializes without a Table and ignores superseded replies even for the same key', async () => {
  const { port1, port2: host } = new MessageChannel()
  const input = vi.fn()
  const ready = connect(port1, session, vi.fn(), input)
  const sent: unknown[] = []
  host.onmessage = (event) => sent.push(event.data)
  host.postMessage(init)
  const sdk = await ready
  await expect(sdk.queryCourses()).rejects.toThrow()
  const receive = vi.fn()
  const record = { v: 0, type: 'record', key: '101' }
  host.postMessage({ ...record, revision: 1, key: null })
  await vi.waitFor(() => expect(input).toHaveBeenCalledWith(null))
  expect(() => sdk.queryRecord('101', receive)).toThrow()
  host.postMessage({ ...record, revision: 2 })
  await vi.waitFor(() => expect(input).toHaveBeenCalledWith('101'))
  expect(() => sdk.queryRecord('201', receive)).toThrow()
  sdk.queryRecord('101', receive)
  await vi.waitFor(() =>
    expect(sent).toContainEqual({ ...record, type: 'queryRecord', revision: 2 }),
  )
  host.postMessage({ ...record, revision: 3 })
  await vi.waitFor(() => expect(input).toHaveBeenCalledTimes(3))
  sdk.queryRecord('101', receive)
  host.postMessage({ v: 0, type: 'recordResult', revision: 2, record: null })
  const detail = {
    key: '101',
    sample: 1234.56,
    title: 'Fire safety',
    durationSeconds: 28800,
    startsOn: '2027-01-12',
    employee: 'Ada Rossi',
  }
  host.postMessage({ v: 0, type: 'recordResult', revision: 3, record: detail })
  await vi.waitFor(() => expect(receive).toHaveBeenCalledWith(detail))
  expect(receive).toHaveBeenCalledTimes(1)
  sdk.dispose()
  host.close()
})

test('the units scope permits one bounded read and a staff save, excluding training operations', async () => {
  const { host, ready } = open()
  const sent: unknown[] = []
  host.onmessage = (event) => sent.push(event.data)
  host.postMessage({ ...init, config: { group: 'units' } })
  const sdk = await ready
  await expect(sdk.queryCourses()).rejects.toThrow()
  const result = sdk.queryUnits()
  await expect(sdk.queryUnits()).rejects.toThrow()
  const row = { key: '1', name: 'Root', type: 'National', parentId: null, staff: 10 }
  host.postMessage({ v: 0, type: 'units', result: { complete: true, rows: [row] } })
  await expect(result).resolves.toEqual({ complete: true, rows: [row] })
  expect(await sdk.updateDuration({ key: '1', expectedSeconds: 60, durationSeconds: 120 })).toBe(
    false,
  )
  const update = { key: '1', staff: 15, expectedStaff: 10 }
  const save = sdk.updateStaff(update)
  host.postMessage({ v: 0, type: 'staffResult', ok: true })
  expect(await save).toBe(true)
  await vi.waitFor(() => expect(sent).toContainEqual({ v: 0, type: 'updateStaff', update }))
  expect(sent).toContainEqual({ v: 0, type: 'query', query: 'units' })
  sdk.dispose()
  host.close()
})

test('a duration result cannot confirm a sample edit', async () => {
  const { host, ready } = open()
  host.postMessage(init)
  const sdk = await ready
  const rows = sdk.queryCourses()
  host.postMessage({ v: 0, type: 'records', records: [] })
  await rows
  const pending = sdk.updateSample({ key: '101', expectedSample: 0, sample: 1.25 })
  host.postMessage({ v: 0, type: 'durationResult', ok: true })
  expect(await pending).toBe(false)
  host.close()
})
