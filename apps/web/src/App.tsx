import { Button, Group, Paper, Title } from '@mantine/core'
import { useCallback, useEffect, useState } from 'react'
import en from '../locales/en/shell.json'
import it from '../locales/it/shell.json'
import { WidgetHost } from './WidgetHost'

const catalogs = { en, it }
type Language = keyof typeof catalogs
type Status = 'checking' | 'connected' | 'offline'

export function App() {
  const [language, setLanguage] = useState<Language>(
    navigator.language.split('-')[0] === 'it' ? 'it' : 'en',
  )
  const messages = catalogs[language]
  const [status, setStatus] = useState<Status>('checking')
  const [organization, setOrganization] = useState(false)
  const [checked, setChecked] = useState<Date>()

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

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
        <Group gap="xs">
          <img alt="" src="/favicon.svg" width="46" height="46" />
          <strong>Nubbist</strong>
        </Group>
        <nav aria-label={messages.examples}>
          <button type="button" aria-pressed={!organization} onClick={() => setOrganization(false)}>
            {messages.training}
          </button>
          <button type="button" aria-pressed={organization} onClick={() => setOrganization(true)}>
            {messages.organization}
          </button>
        </nav>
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
  const [record, setRecord] = useState<{ key: string | null }>({ key: null })
  const select = useCallback((key: string | null) => {
    setRecord((current) => (current.key === key ? current : { key }))
  }, [])
  const refresh = useCallback((key: string) => {
    setRecord((current) => (current.key === key ? { key } : current))
  }, [])

  return (
    <div className="widgets">
      <WidgetHost
        id={organization ? 'units' : 'safety'}
        onSelection={select}
        onSaved={refresh}
        language={language}
        labels={messages}
      />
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
