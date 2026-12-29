import { Button, Group, Paper, Title } from '@mantine/core'
import { type Language, type Locale, resolvePreferences } from '@nubbist/i18n'
import { type CSSProperties, useCallback, useEffect, useState } from 'react'
import { Account } from './Account'
import { Languages, type Translate, useShell } from './i18n'
import { WidgetHost } from './WidgetHost'

type Status = 'checking' | 'connected' | 'offline'

export function App() {
  return new URLSearchParams(location.search).has('demo') ? <Demo /> : <Account />
}

function Demo() {
  // The public examples keep their own paired language and format presets.
  const [{ language, locale }, setDemo] = useState(() =>
    resolvePreferences(undefined, navigator.languages),
  )
  const t = useShell(language)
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
        <a href="/" aria-label={t('home')} className="brand-link">
          <img alt="" src="/favicon.svg" width="46" height="46" />
          <strong>Nubbist</strong>
        </a>
        <nav aria-label={t('examples')}>
          <button type="button" aria-pressed={!organization} onClick={() => setOrganization(false)}>
            {t('training')}
          </button>
          <button type="button" aria-pressed={organization} onClick={() => setOrganization(true)}>
            {t('organization')}
          </button>
        </nav>
        <Languages
          label={t('language')}
          language={language}
          onChange={(language) =>
            setDemo({ language, locale: language === 'it' ? 'it-IT' : 'en-US' })
          }
        />
      </header>
      <main>
        <Title order={1}>{organization ? t('organization') : t('courses')}</Title>
        <Examples
          key={String(organization)}
          organization={organization}
          language={language}
          locale={locale}
          t={t}
        />
        <Paper className="connection" radius="lg">
          <Group className="summary" justify="space-between">
            <Title order={2} size="lg">
              {t('server')}
            </Title>
            <span role="status" className={status}>
              <span aria-hidden="true">
                {{ checking: '…', connected: '✓', offline: '!' }[status]}
              </span>
              {t(status)}
            </span>
          </Group>
          <Group className="details" justify="space-between">
            <span>
              {t('checked')} {checked?.toLocaleTimeString(locale) ?? '—'}
            </span>
            <Button
              radius="md"
              color="var(--action-primary)"
              disabled={status === 'checking'}
              onClick={() => setStatus('checking')}
            >
              {t('retry')}
            </Button>
          </Group>
        </Paper>
      </main>
    </>
  )
}

function Examples({
  organization,
  language,
  locale,
  t,
}: {
  organization: boolean
  language: Language
  locale: Locale
  t: Translate
}) {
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
        locale={locale}
        t={t}
      />
      {!organization && (
        <hr
          className="divider"
          aria-label={t('resize')}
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
        locale={locale}
        t={t}
      />
      {!organization && <WidgetHost id="technical" language={language} locale={locale} t={t} />}
    </div>
  )
}
