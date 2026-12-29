import { Button, Group, Paper, Title } from '@mantine/core'
import { type CSSProperties, type ReactNode, useCallback, useEffect, useState } from 'react'
import en from '../locales/en/shell.json'
import it from '../locales/it/shell.json'
import { Account } from './Account'
import { WidgetHost } from './WidgetHost'

const catalogs = { en, it }
type Language = keyof typeof catalogs
type Status = 'checking' | 'connected' | 'offline'

export function App() {
  const [language, setLanguage] = useState<Language>(
    navigator.language.split('-')[0] === 'it' ? 'it' : 'en',
  )
  const messages = catalogs[language]
  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const languages = (
    <Group gap={2} role="group" aria-label={messages.language} className="languages">
      {(['en', 'it'] as const).map((code) => (
        <button
          type="button"
          key={code}
          lang={code}
          aria-pressed={language === code}
          onClick={() => setLanguage(code)}
        >
          {code === 'en' ? 'English' : 'Italiano'}
        </button>
      ))}
    </Group>
  )
  if (new URLSearchParams(location.search).has('demo')) {
    return <Demo language={language} languages={languages} />
  }
  return <Account messages={messages}>{languages}</Account>
}

function Demo({ language, languages }: { language: Language; languages: ReactNode }) {
  const messages = catalogs[language]
  const [status, setStatus] = useState<Status>('checking')
  const [organization, setOrganization] = useState(false)
  const [checked, setChecked] = useState<Date>()

  useEffect(() => {
    if (status !== 'checking') return
    const controller = new AbortController()
    async function check() {
      let result: Status = 'offline'
      try {
        const response = await fetch('/api/health', {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        })
        if (response.ok && (await response.json()).status === 'ok') result = 'connected'
      } catch {
        // Network errors, timeouts and invalid responses all mean unavailable.
      }
      if (!controller.signal.aborted) {
        setChecked(new Date())
        setStatus(result)
      }
    }
    void check()
    return () => controller.abort()
  }, [status])

  return (
    <>
      <header>
        <a href="/" aria-label={messages.home} className="brand-link">
          <img alt="" src="/favicon.svg" width="46" height="46" />
          <strong>Nubbist</strong>
        </a>
        <nav aria-label={messages.examples}>
          <button type="button" aria-pressed={!organization} onClick={() => setOrganization(false)}>
            {messages.training}
          </button>
          <button type="button" aria-pressed={organization} onClick={() => setOrganization(true)}>
            {messages.organization}
          </button>
        </nav>
        {languages}
      </header>
      <main>
        <Title order={1}>{organization ? messages.organization : messages.courses}</Title>
        <Examples key={String(organization)} organization={organization} language={language} />
        <Paper className="connection" radius="lg">
          <Group className="summary" justify="space-between">
            <Title order={2} size="lg">
              {messages.server}
            </Title>
            <span role="status" className={status}>
              <span aria-hidden="true">
                {{ checking: '…', connected: '✓', offline: '!' }[status]}
              </span>
              {messages[status]}
            </span>
          </Group>
          <Group className="details" justify="space-between">
            <span>
              {messages.checked} {checked?.toLocaleTimeString(language) ?? '—'}
            </span>
            <Button
              radius="md"
              color="var(--action-primary)"
              disabled={status === 'checking'}
              onClick={() => setStatus('checking')}
            >
              {messages.retry}
            </Button>
          </Group>
        </Paper>
      </main>
    </>
  )
}

function Examples({ organization, language }: { organization: boolean; language: Language }) {
  const messages = catalogs[language]
  const [columns, setColumns] = useState(8)
  function resize(value: number) {
    setColumns(Math.min(9, Math.max(5, value)))
  }
  const [record, setRecord] = useState<{ key: string | null }>({ key: null })
  const select = useCallback((key: string | null) => {
    setRecord((current) => (current.key === key ? current : { key }))
  }, [])
  const refresh = useCallback((key: string) => {
    setRecord((current) => (current.key === key ? { key } : current))
  }, [])

  return (
    <div className="widgets" style={{ '--split': columns } as CSSProperties}>
      <WidgetHost
        id={organization ? 'units' : 'safety'}
        onSelection={select}
        onSaved={refresh}
        language={language}
        labels={messages}
      />
      {!organization && (
        <hr
          className="divider"
          aria-label={messages.resize}
          aria-orientation="vertical"
          aria-controls="safety"
          aria-valuemin={5}
          aria-valuemax={9}
          aria-valuenow={columns}
          tabIndex={0}
          onKeyDown={(event) => {
            const keys: Record<string, number> = {
              ArrowLeft: columns - 1,
              ArrowRight: columns + 1,
              Home: 5,
              End: 9,
            }
            if (!Object.hasOwn(keys, event.key)) return
            event.preventDefault()
            resize(keys[event.key])
          }}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return
            // Prevent the default focus transfer away from a live frame editor.
            event.preventDefault()
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            const divider = event.currentTarget
            if (!divider.hasPointerCapture(event.pointerId)) return
            const box = divider.parentElement?.getBoundingClientRect()
            if (box) resize(Math.round((12 * (event.clientX - box.left)) / box.width))
          }}
          onPointerUp={(event) => event.currentTarget.releasePointerCapture(event.pointerId)}
        />
      )}
      <WidgetHost
        id={organization ? 'unitCard' : 'card'}
        record={record}
        language={language}
        labels={messages}
      />
      {!organization && <WidgetHost id="technical" language={language} labels={messages} />}
    </div>
  )
}
