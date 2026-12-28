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
