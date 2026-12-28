import {
  assets,
  type Config,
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
  const policy = `default-src 'none'; script-src 'sha256-${pkg.script}'; style-src 'sha256-${pkg.style}'; base-uri 'none'; form-action 'none'`
  return `<!doctype html><html data-session="${session}" data-origin="${location.origin}">
    <head><meta http-equiv="Content-Security-Policy" content="${policy}">
    <style>${files.style}</style></head><body><script>${files.script}</script></body></html>`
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
    for (const row of rows) allowed.add(row.key)
    phase = 'active'
    send({ v: 0, type: 'records', records: rows })
    clearTimeout(timer)
    onReady()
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
