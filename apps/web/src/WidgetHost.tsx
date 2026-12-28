import type { Config, LocaleContext } from '@nubbist/contracts'
import { useEffect, useRef, useState } from 'react'
import { mountWidget } from './widgetSession'

type Props = {
  group: Config['group']
  language: LocaleContext['language']
  labels: Record<'safety' | 'technical' | 'selected' | 'failed' | 'loading', string>
}

function snapshot(language: Props['language']): LocaleContext {
  return { language, locale: language === 'it' ? 'it-IT' : 'en-US', timeZone: 'Europe/Rome' }
}

export function WidgetHost(props: Props) {
  // Scope changes require a fresh frame, channel and selection.
  return <WidgetInstance key={props.group} {...props} />
}

function WidgetInstance({ group, language, labels }: Props) {
  const frame = useRef<HTMLIFrameElement>(null)
  const session = useRef<ReturnType<typeof mountWidget>>(undefined)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [key, setKey] = useState<string>()
  const locale = useRef(snapshot(language))

  useEffect(() => {
    locale.current = snapshot(language)
    session.current?.setLocale(locale.current)
  }, [language])

  useEffect(() => {
    if (!frame.current) return
    const instance = mountWidget(
      frame.current,
      { group },
      locale.current,
      () => setStatus('ready'),
      setKey,
      () => {
        setStatus('failed')
        setKey(undefined)
      },
    )
    session.current = instance
    return instance.dispose
  }, [group])

  return (
    <section className="widget">
      <h2>{labels[group]}</h2>
      {status !== 'ready' && <p role="alert">{labels[status]}</p>}
      {status !== 'failed' && (
        <iframe
          title={labels[group]}
          ref={frame}
          hidden={status !== 'ready'}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          allow="clipboard-read 'none'; clipboard-write 'none'; camera 'none'; microphone 'none'; geolocation 'none'"
        />
      )}
      <footer>
        {labels.selected} <output>{key ?? '—'}</output>
      </footer>
    </section>
  )
}
