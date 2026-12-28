import type { LocaleContext } from '@nubbist/contracts'
import { connect, type WidgetContext } from './session'

export type { WidgetContext }

export function initialize(onLocale: (locale: LocaleContext) => void): Promise<WidgetContext> {
  const { session, origin } = document.documentElement.dataset
  if (!session || !origin || window.parent === window) throw new Error('Missing host')
  const { port1, port2 } = new MessageChannel()
  const ready = connect(port1, session, onLocale)
  window.parent.postMessage({ v: 0, type: 'hello', session }, origin, [port2])
  return ready
}

export {
  type EditorContext,
  type FieldContext,
  type FieldPlugin,
  loadDuration,
  provideDuration,
} from './field'
