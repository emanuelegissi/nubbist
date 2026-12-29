import {
  assets,
  type Config,
  type DurationUpdate,
  detail,
  fromWidget,
  type HostMessage,
  hello,
  type LocaleContext,
  manifest,
  records,
  type SampleUpdate,
  type StaffUpdate,
  unit,
  unitResult,
} from '@nubbist/contracts'

async function read(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal, credentials: 'omit', redirect: 'error' })
  if (!response.ok) throw new Error('Widget request failed')
  return response.json()
}

type Kind = 'table' | 'card' | 'tree-table'

async function frameDocument(
  kind: Kind,
  group: Config['group'],
  session: string,
  signal: AbortSignal,
) {
  const base = `/api/widgets/${kind}`
  const pkg = manifest.parse(await read(base, signal))
  if (pkg.id !== `org.nubbist.${kind}`) throw new Error('Unexpected widget')
  const files = assets.parse(await read(`${base}/${pkg.revision}`, signal))
  if (/<\/script/i.test(files.script) || /<\/style/i.test(files.style))
    throw new Error('Invalid asset')
  const field =
    group !== 'units' && pkg.field && files.field && !/<\/script/i.test(files.field)
      ? files.field
      : null
  const hash = field && pkg.field ? ` 'sha256-${pkg.field.hash}'` : ''
  const moduleTag = field ? `<script type="module">${field}</script>` : ''
  const policy = `default-src 'none'; script-src 'sha256-${pkg.script}'${hash}; style-src 'sha256-${pkg.style}'; base-uri 'none'; form-action 'none'`
  return `<!doctype html><html data-session="${session}" data-origin="${location.origin}">
    <head><meta http-equiv="Content-Security-Policy" content="${policy}">
    <style>${files.style}</style></head><body><script>${files.script}</script>${moduleTag}</body></html>`
}

export function mountWidget(
  frame: HTMLIFrameElement,
  kind: Kind,
  config: Config,
  initial: LocaleContext,
  onReady: () => void,
  onSelect: (key: string | null) => void,
  onSaved: (key: string) => void,
  onError: () => void,
) {
  const session = crypto.randomUUID()
  const controller = new AbortController()
  const { signal } = controller
  let locale = initial
  let port: MessagePort | undefined
  let phase: 'hello' | 'ready' | 'query' | 'loading' | 'active' = 'hello'
  const allowed = new Set<string>()
  const editable = new Set<string>()
  let record: string | null = null
  let revision = 0
  let lookup: AbortController | undefined
  let saving = false
  const timer = setTimeout(fail, 7000)

  function send(message: HostMessage) {
    port?.postMessage(message)
  }
  function dispose() {
    if (signal.aborted) return
    controller.abort()
    if (kind !== 'card') onSelect(null)
    clearTimeout(timer)
    send({ v: 0, type: 'dispose' })
    port?.close()
    port = undefined
    allowed.clear()
    editable.clear()
  }
  function fail() {
    if (signal.aborted) return
    dispose()
    onError()
  }
  function publishRecord() {
    lookup?.abort()
    lookup = undefined
    send({ v: 0, type: 'record', key: record, revision: ++revision })
  }
  async function queryRecord(key: string, requested: number) {
    lookup = new AbortController()
    const request = AbortSignal.any([signal, lookup.signal, AbortSignal.timeout(5000)])
    let result = null
    try {
      const row = (config.group === 'units' ? unit : detail).parse(
        await read(`/api/fixtures/${config.group}/${key}`, request),
      )
      if (row.key === key) result = row
    } catch {
      // Unavailable records never leave the previous record visible.
    }
    if (!signal.aborted && revision === requested)
      send({ v: 0, type: 'recordResult', revision, record: result })
  }
  async function query() {
    phase = 'loading'
    const data = await read(`/api/fixtures/${config.group}`, signal)
    if (signal.aborted) return
    if (kind === 'tree-table') {
      const result = unitResult.parse(data)
      if (result.complete)
        for (const row of result.rows) {
          allowed.add(row.key)
          editable.add(row.key)
        }
      send({ v: 0, type: 'units', result })
    } else {
      const rows = records.parse(data)
      for (const row of rows) {
        allowed.add(row.key)
        if (row.canEdit) editable.add(row.key)
      }
      send({ v: 0, type: 'records', records: rows })
    }
    phase = 'active'
    clearTimeout(timer)
    onReady()
  }
  async function save(update: DurationUpdate | StaffUpdate | SampleUpdate) {
    saving = true
    let ok = false
    try {
      const response = await fetch(`/api/fixtures/${config.group}`, {
        method: 'PATCH',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      })
      ok = response.status === 204
    } catch {
      // A network failure cannot confirm whether the server committed.
    } finally {
      saving = false
      send({
        v: 0,
        type:
          'sample' in update
            ? 'sampleResult'
            : kind === 'tree-table'
              ? 'staffResult'
              : 'durationResult',
        ok,
      })
      if (ok && !signal.aborted) onSaved(update.key)
    }
  }
  function receive(event: MessageEvent) {
    if (signal.aborted) return
    const result = fromWidget.safeParse(event.data)
    if (!result.success || event.ports.length) return fail()
    const message = result.data
    if (phase === 'ready' && message.type === 'ready' && message.session === session) {
      if (kind !== 'card') phase = 'query'
      else {
        phase = 'active'
        clearTimeout(timer)
        publishRecord()
        onReady()
      }
    } else if (kind === 'card') {
      if (phase !== 'active' || message.type !== 'queryRecord') return fail()
      if (message.revision < revision) return
      if (message.revision !== revision || message.key !== record || lookup) return fail()
      void queryRecord(message.key, message.revision)
    } else if (phase === 'query' && message.type === 'query') {
      if (message.query !== (kind === 'tree-table' ? 'units' : 'courses')) return fail()
      void query().catch(fail)
    } else if (
      phase === 'active' &&
      ((kind === 'tree-table' && message.type === 'updateStaff') ||
        (kind === 'table' &&
          (message.type === 'updateDuration' || message.type === 'updateSample')))
    ) {
      if (saving || !editable.has(message.update.key)) return fail()
      void save(message.update)
    } else if (
      phase === 'active' &&
      message.type === 'selectedRecord' &&
      (message.key === null || allowed.has(message.key))
    ) {
      onSelect(message.key)
    } else {
      fail()
    }
  }

  window.addEventListener(
    'message',
    (event) => {
      if (!event.source || event.source !== frame.contentWindow) return
      const parsed = hello.safeParse(event.data)
      if (
        phase !== 'hello' ||
        event.origin !== 'null' ||
        !parsed.success ||
        parsed.data.session !== session ||
        event.ports.length !== 1
      )
        return fail()
      port = event.ports[0]
      port.onmessage = receive
      port.onmessageerror = fail
      phase = 'ready'
      send({ v: 0, type: 'init', session, config, i18n: locale })
    },
    { signal },
  )
  window.addEventListener('pagehide', dispose, { signal })
  void frameDocument(kind, config.group, session, signal)
    .then((html) => {
      if (signal.aborted) return
      let loaded = false
      frame.addEventListener(
        'load',
        () => {
          if (loaded) fail()
          loaded = true
        },
        { signal },
      )
      frame.srcdoc = html
    })
    .catch(fail)

  return {
    dispose,
    setRecord(key: string | null) {
      record = key
      if (kind === 'card' && phase === 'active') publishRecord()
    },
    setLocale(value: LocaleContext) {
      locale = value
      if (phase !== 'hello') send({ v: 0, type: 'locale', i18n: value })
    },
  }
}
