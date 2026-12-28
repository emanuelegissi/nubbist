import {
  assets,
  type Config,
  type DurationUpdate,
  fromWidget,
  type HostMessage,
  hello,
  type LocaleContext,
  manifest,
  records,
} from '@nubbist/contracts'

async function read(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal, credentials: 'omit', redirect: 'error' })
  if (!response.ok) throw new Error('Widget request failed')
  return response.json()
}

async function frameDocument(session: string, signal: AbortSignal) {
  const base = '/api/widgets/table'
  const pkg = manifest.parse(await read(base, signal))
  const files = assets.parse(await read(`${base}/${pkg.revision}`, signal))
  if (/<\/script/i.test(files.script) || /<\/style/i.test(files.style))
    throw new Error('Invalid asset')
  const field = pkg.field && files.field && !/<\/script/i.test(files.field) ? files.field : null
  const hash = field && pkg.field ? ` 'sha256-${pkg.field.hash}'` : ''
  const moduleTag = field ? `<script type="module">${field}</script>` : ''
  const policy = `default-src 'none'; script-src 'sha256-${pkg.script}'${hash}; style-src 'sha256-${pkg.style}'; base-uri 'none'; form-action 'none'`
  return `<!doctype html><html data-session="${session}" data-origin="${location.origin}">
    <head><meta http-equiv="Content-Security-Policy" content="${policy}">
    <style>${files.style}</style></head><body><script>${files.script}</script>${moduleTag}</body></html>`
}

export function mountWidget(
  frame: HTMLIFrameElement,
  config: Config,
  initial: LocaleContext,
  onReady: () => void,
  onSelect: (key: string) => void,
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
  let saving = false
  const timer = setTimeout(fail, 7000)

  function send(message: HostMessage) {
    port?.postMessage(message)
  }
  function dispose() {
    if (signal.aborted) return
    controller.abort()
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
  async function query() {
    phase = 'loading'
    const rows = records.parse(await read(`/api/fixtures/${config.group}`, signal))
    if (signal.aborted) return
    for (const row of rows) {
      allowed.add(row.key)
      if (row.canEdit) editable.add(row.key)
    }
    phase = 'active'
    send({ v: 0, type: 'records', records: rows })
    clearTimeout(timer)
    onReady()
  }
  async function save(update: DurationUpdate) {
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
      send({ v: 0, type: 'durationResult', ok })
    }
  }
  function receive(event: MessageEvent) {
    if (signal.aborted) return
    const result = fromWidget.safeParse(event.data)
    if (!result.success || event.ports.length) return fail()
    const message = result.data
    if (phase === 'ready' && message.type === 'ready' && message.session === session) {
      phase = 'query'
    } else if (phase === 'query' && message.type === 'query') {
      void query().catch(fail)
    } else if (phase === 'active' && message.type === 'updateDuration') {
      if (saving || !editable.has(message.update.key)) return fail()
      void save(message.update)
    } else if (
      phase === 'active' &&
      message.type === 'selectedRecord' &&
      allowed.has(message.key)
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
  void frameDocument(session, signal)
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
    setLocale(value: LocaleContext) {
      locale = value
      if (phase !== 'hello') send({ v: 0, type: 'locale', i18n: value })
    },
  }
}
