import type { Config, LocaleContext } from '@nubbist/contracts'
import { useEffect, useRef, useState } from 'react'
import { mountWidget } from './widgetSession'

type Props = {
  id: Config['group'] | 'card'
  record?: { key: string | null }
  onSelection?: (key: string | null) => void
  onSaved?: (key: string) => void
  language: LocaleContext['language']
  labels: Record<'card' | 'safety' | 'technical' | 'selected' | 'failed' | 'loading', string>
}

function snapshot(language: Props['language']): LocaleContext {
  return { language, locale: language === 'it' ? 'it-IT' : 'en-US', timeZone: 'Europe/Rome' }
}

export function WidgetHost(props: Props) {
  // Scope changes require a fresh frame, channel and selection.
  return <WidgetInstance key={props.id} {...props} />
}

function WidgetInstance({ id, language, labels, record, onSelection, onSaved }: Props) {
  const frame = useRef<HTMLIFrameElement>(null)
  const session = useRef<ReturnType<typeof mountWidget>>(undefined)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [key, setKey] = useState<string | null>(null)
  const locale = useRef(snapshot(language))

  useEffect(() => {
    locale.current = snapshot(language)
    session.current?.setLocale(locale.current)
  }, [language])

  useEffect(() => {
    if (!frame.current) return
    const instance = mountWidget(
      frame.current,
      id === 'card' ? 'card' : 'table',
      { group: id === 'card' ? 'safety' : id },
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
    <section className="widget" data-widget={id}>
      <h2>{labels[id]}</h2>
      {status !== 'ready' && <p role="alert">{labels[status]}</p>}
      {status !== 'failed' && (
        <iframe
          title={labels[id]}
          ref={frame}
          hidden={status !== 'ready'}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          allow="clipboard-read 'none'; clipboard-write 'none'; camera 'none'; microphone 'none'; geolocation 'none'"
        />
      )}
      {id !== 'card' && (
        <footer>
          {labels.selected} <output>{key ?? '—'}</output>
        </footer>
      )}
    </section>
  )
}
