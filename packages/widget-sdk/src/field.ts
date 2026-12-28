import type { LocaleContext } from '@nubbist/contracts'

export interface FieldContext<T> {
  readonly value: T
  readonly i18n: LocaleContext
}

export interface EditorContext<T> extends FieldContext<T> {
  change(value: T): void
  commit(value: T): Promise<boolean>
  cancel(): void
}

export interface FieldPlugin<T> {
  format(value: T): string
  parse(text: string): T
  toClipboard(value: T): string
  fromClipboard(text: string): T
  render(element: HTMLElement, context: FieldContext<T>): () => void
  edit(
    element: HTMLElement,
    context: EditorContext<T>,
    paste?: string,
  ): {
    localize(i18n: LocaleContext): void
    dispose(): void
  }
}

// Each application widget starts synchronously. Its one approved module runs before DOMContentLoaded.
const eventName = 'nubbist:training-duration'
export function provideDuration(plugin: FieldPlugin<number>) {
  document.dispatchEvent(new CustomEvent(eventName, { detail: plugin }))
}

export function loadDuration() {
  return new Promise<FieldPlugin<number> | undefined>((resolve) => {
    const listener = (event: Event) => resolve((event as CustomEvent<FieldPlugin<number>>).detail)
    document.addEventListener(eventName, listener, { once: true })
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        document.removeEventListener(eventName, listener)
        resolve(undefined)
      },
      { once: true },
    )
  })
}
