import {
  type Config,
  type Course,
  type DurationUpdate,
  fromHost,
  type LocaleContext,
  type WidgetMessage,
} from '@nubbist/contracts'

export interface WidgetContext {
  readonly config: Readonly<Config>
  readonly i18n: Readonly<LocaleContext>
  queryCourses(): Promise<Course[]>
  updateDuration(update: DurationUpdate): Promise<boolean>
  select(key: string): void
  dispose(): void
}

// Only one write can be pending in a Table instance.
export function connect(
  port: MessagePort,
  session: string,
  onLocale: (locale: LocaleContext) => void,
) {
  const ready = Promise.withResolvers<WidgetContext>()
  let pending: PromiseWithResolvers<Course[]> | undefined
  let saving: PromiseWithResolvers<boolean> | undefined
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
    saving?.resolve(false)
    saving = undefined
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
        updateDuration(update) {
          if (phase !== 'active' || saving) return Promise.resolve(false)
          saving = Promise.withResolvers<boolean>()
          timer = setTimeout(dispose, 7000)
          send({ v: 0, type: 'updateDuration', update })
          return saving.promise
        },
        select(key) {
          if (phase === 'active') send({ v: 0, type: 'selectedRecord', key })
        },
        dispose,
      })
    } else if (message.type === 'locale') {
      locale = message.i18n
      onLocale(locale)
    } else if (message.type === 'durationResult' && saving) {
      clearTimeout(timer)
      saving.resolve(message.ok)
      saving = undefined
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
