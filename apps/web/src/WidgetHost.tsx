import type { Config, LocaleContext } from '@nubbist/contracts'
import { useEffect, useRef, useState } from 'react'
import type { Translate } from './i18n'
import { mountWidget } from './widgetSession'

type Props = {
  id: Config['group'] | 'card' | 'unitCard'
  record?: { key: string | null }
  onSelection?: (key: string | null) => void
  onSaved?: (key: string) => void
  language: LocaleContext['language']
  locale: LocaleContext['locale']
  t: Translate
}

export function WidgetHost(props: Props) {
  // Scope changes require a fresh frame, channel and selection.
  return <WidgetInstance key={props.id} {...props} />
}

function WidgetInstance({ id, language, locale: region, t, record, onSelection, onSaved }: Props) {
  const frame = useRef<HTMLIFrameElement>(null)
  const session = useRef<ReturnType<typeof mountWidget>>(undefined)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [key, setKey] = useState<string | null>(null)
  const locale = useRef<LocaleContext>({ language, locale: region, timeZone: 'Europe/Rome' })

  useEffect(() => {
    locale.current = { language, locale: region, timeZone: 'Europe/Rome' }
    session.current?.setLocale(locale.current)
  }, [language, region])

  useEffect(() => {
    if (!frame.current) return
    const instance = mountWidget(
      frame.current,
      id === 'units' ? 'tree-table' : id === 'card' || id === 'unitCard' ? 'card' : 'table',
      { group: id === 'card' ? 'safety' : id === 'unitCard' ? 'units' : id },
      locale.current,
      () => setStatus('ready'),
      (value) => {
        setKey(value)
        onSelection?.(value)
      },
      (key) => onSaved?.(key),
      () => {
        setStatus('failed')
      },
    )
    session.current = instance
    return instance.dispose
  }, [id, onSelection, onSaved])

  useEffect(() => {
    if (record) session.current?.setRecord(record.key)
  }, [record])

  return (
    <section id={id} className="widget" data-widget={id}>
      <h2>{t(id)}</h2>
      {status !== 'ready' && <p role="alert">{t(status)}</p>}
      {status !== 'failed' && (
        <iframe
          lang={language}
          title={t(id)}
          ref={frame}
          hidden={status !== 'ready'}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          allow="clipboard-read 'none'; clipboard-write 'none'; camera 'none'; microphone 'none'; geolocation 'none'"
        />
      )}
      {id !== 'card' && id !== 'unitCard' && (
        <footer>
          {t('selected')} <output>{key ?? '—'}</output>
        </footer>
      )}
    </section>
  )
}
