import {
  type Config,
  type Course,
  type Detail,
  type DurationUpdate,
  fromHost,
  type LocaleContext,
  type SampleUpdate,
  type StaffUpdate,
  type UnitResult,
  type WidgetMessage,
} from '@nubbist/contracts'

export interface WidgetContext {
  readonly config: Readonly<Config>
  readonly i18n: Readonly<LocaleContext>
  queryUnits(): Promise<UnitResult>
  updateStaff(update: StaffUpdate): Promise<boolean>
  queryCourses(): Promise<Course[]>
  updateSample(update: SampleUpdate): Promise<boolean>
  updateDuration(update: DurationUpdate): Promise<boolean>
  select(key: string | null): void
  queryRecord(key: string, receive: (record: Detail | null) => void): void
  dispose(): void
}

// Only one write can be pending in a Table instance.
export function connect(
  port: MessagePort,
  session: string,
  onLocale: (locale: LocaleContext) => void,
  onRecord?: (key: string | null) => void,
) {
  const ready = Promise.withResolvers<WidgetContext>()
  let pending: PromiseWithResolvers<Course[]> | undefined
  let units: PromiseWithResolvers<UnitResult> | undefined
  let saving: PromiseWithResolvers<boolean> | undefined
  let organization = false
  let input: string | null = null
  let revision = 0
  let receiveRecord: ((record: Detail | null) => void) | undefined
  let locale: LocaleContext
  let phase: 'init' | 'ready' | 'reading' | 'active' | 'closed' = 'init'
  let timer = setTimeout(dispose, 5000)

  function send(message: WidgetMessage) {
    port.postMessage(message)
  }
  let expectedResult: 'sampleResult' | 'staffResult' | 'durationResult'
  function save(
    message: Extract<WidgetMessage, { type: 'updateDuration' | 'updateStaff' | 'updateSample' }>,
  ) {
    if (phase !== 'active' || saving) return Promise.resolve(false)
    expectedResult =
      message.type === 'updateSample'
        ? 'sampleResult'
        : organization
          ? 'staffResult'
          : 'durationResult'
    saving = Promise.withResolvers<boolean>()
    timer = setTimeout(dispose, 7000)
    send(message)
    return saving.promise
  }
  function dispose() {
    if (phase === 'closed') return
    phase = 'closed'
    clearTimeout(timer)
    send({ v: 0, type: 'dispose' })
    port.close()
    globalThis.removeEventListener?.('pagehide', dispose)
    const error = new Error('Widget session closed')
    receiveRecord = undefined
    saving?.resolve(false)
    saving = undefined
    units?.reject(error)
    units = undefined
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
      organization = message.config.group === 'units'
      ready.resolve({
        config: Object.freeze(message.config),
        get i18n() {
          return locale
        },
        queryRecord(key, receive) {
          if (phase !== 'ready' || input !== key || receiveRecord)
            throw new Error('Record unavailable')
          receiveRecord = receive
          send({ v: 0, type: 'queryRecord', key, revision })
        },
        queryUnits() {
          if (!organization || onRecord || phase !== 'ready')
            return Promise.reject(new Error('Query unavailable'))
          phase = 'reading'
          units = Promise.withResolvers<UnitResult>()
          timer = setTimeout(dispose, 5000)
          send({ v: 0, type: 'query', query: 'units' })
          return units.promise
        },
        queryCourses() {
          if (organization || onRecord || phase !== 'ready')
            return Promise.reject(new Error('Query unavailable'))
          phase = 'reading'
          pending = Promise.withResolvers<Course[]>()
          timer = setTimeout(dispose, 5000)
          send({ v: 0, type: 'query', query: 'courses' })
          return pending.promise
        },
        updateSample(update) {
          return organization
            ? Promise.resolve(false)
            : save({ v: 0, type: 'updateSample', update })
        },
        updateDuration(update) {
          return organization
            ? Promise.resolve(false)
            : save({ v: 0, type: 'updateDuration', update })
        },
        updateStaff(update) {
          return organization ? save({ v: 0, type: 'updateStaff', update }) : Promise.resolve(false)
        },
        select(key) {
          if (phase === 'active') send({ v: 0, type: 'selectedRecord', key })
        },
        dispose,
      })
    } else if (message.type === 'record' && onRecord && phase === 'ready') {
      if (message.revision <= revision) return
      revision = message.revision
      input = message.key
      receiveRecord = undefined
      onRecord(input)
    } else if (message.type === 'recordResult' && onRecord) {
      if (message.revision < revision) return
      if (
        message.revision !== revision ||
        !receiveRecord ||
        (message.record && message.record.key !== input)
      )
        return dispose()
      input = null
      const receive = receiveRecord
      receiveRecord = undefined
      receive(message.record)
    } else if (message.type === 'locale') {
      locale = message.i18n
      onLocale(locale)
    } else if (message.type === 'units' && units) {
      clearTimeout(timer)
      phase = 'active'
      units.resolve(message.result)
      units = undefined
    } else if (saving && message.type === expectedResult) {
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
