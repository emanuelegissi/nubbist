import {
  type Config,
  type Course,
  fromHost,
  type LocaleContext,
  type WidgetMessage,
} from '@nubbist/contracts'

export interface WidgetContext {
  readonly config: Readonly<Config>
  readonly i18n: Readonly<LocaleContext>
  queryCourses(): Promise<Course[]>
  select(key: string): void
  dispose(): void
}

// v0 permits a single read, so a reply can only match one pending request.
export function connect(
  port: MessagePort,
  session: string,
  onLocale: (locale: LocaleContext) => void,
) {
  const ready = Promise.withResolvers<WidgetContext>()
  let pending: PromiseWithResolvers<Course[]> | undefined
  let locale: LocaleContext
  let phase: 'init' | 'ready' | 'reading' | 'active' | 'closed' = 'init'
  let timer = setTimeout(dispose, 5000)

  function send(message: WidgetMessage) {
    port.postMessage(message)
  }
  function dispose() {
    if (phase === 'closed') return
    phase = 'closed'
    clearTimeout(timer)
    send({ v: 0, type: 'dispose' })
    port.close()
    globalThis.removeEventListener?.('pagehide', dispose)
    const error = new Error('Widget session closed')
    pending?.reject(error)
    pending = undefined
    ready.reject(error)
  }
  globalThis.addEventListener?.('pagehide', dispose)
  port.onmessageerror = dispose
  port.onmessage = (event) => {
    if (phase === 'closed') return
    const result = fromHost.safeParse(event.data)
    if (!result.success || event.ports.length) return dispose()
    const message = result.data
    if (phase === 'init') {
      if (message.type !== 'init' || message.session !== session) return dispose()
      clearTimeout(timer)
      phase = 'ready'
      locale = message.i18n
      send({ v: 0, type: 'ready', session })
      ready.resolve({
        config: Object.freeze(message.config),
        get i18n() {
          return locale
        },
        queryCourses() {
          if (phase !== 'ready') return Promise.reject(new Error('Query unavailable'))
          phase = 'reading'
          pending = Promise.withResolvers<Course[]>()
          timer = setTimeout(dispose, 5000)
          send({ v: 0, type: 'query', query: 'courses' })
          return pending.promise
        },
        select(key) {
          if (phase === 'active') send({ v: 0, type: 'selectedRecord', key })
        },
        dispose,
      })
    } else if (message.type === 'locale') {
      locale = message.i18n
      onLocale(locale)
    } else if (message.type === 'records' && pending) {
      clearTimeout(timer)
      phase = 'active'
      pending.resolve(message.records)
      pending = undefined
    } else {
      dispose()
    }
  }
  return ready.promise
}
