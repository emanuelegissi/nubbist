import type { LocaleContext } from '@nubbist/contracts'
import { formatNumber, parseNumber } from './numbers'

const labels = {
  en: {
    staff: 'Staff',
    sample: 'Sample',
    invalidSample: 'Use a number like',
    cancel: 'Cancel',
    save: 'Save',
    invalid: 'Enter a non-negative whole number.',
    failed: 'Save not confirmed. Reload to check the stored value.',
  },
  it: {
    staff: 'Personale',
    sample: 'Esempio',
    invalidSample: 'Usa un numero come',
    cancel: 'Annulla',
    save: 'Salva',
    invalid: 'Inserisci un numero intero non negativo.',
    failed: 'Salvataggio non confermato. Ricarica per verificare il valore.',
  },
}

export function numberEditor(
  kind: 'integer' | 'decimal',
  heading: string,
  initial: number,
  locale: LocaleContext,
  commit: (value: number) => Promise<boolean>,
) {
  return {
    heading,
    open(panel: HTMLElement, close: () => void, paste?: string) {
      // Retain the opening locale even when labels change during editing.
      const decimal = kind === 'decimal'
      const example = formatNumber(1234.56, locale.locale, 'decimal')
      const fields = document.createElement('fieldset')
      const input = document.createElement('input')
      input.inputMode = decimal ? 'decimal' : 'numeric'
      input.value = paste?.replace(/[\r\n]/g, ' ') ?? formatNumber(initial, locale.locale, kind)
      const status = document.createElement('div')
      status.setAttribute('role', 'status')
      const actions = document.createElement('div')
      const cancel = document.createElement('button')
      cancel.type = 'button'
      cancel.onclick = close
      const save = document.createElement('button')
      save.type = 'button'
      actions.append(cancel, save)
      fields.append(input, status, actions)
      panel.append(fields)
      let error: 'invalid' | 'failed' | undefined
      let text = labels[locale.language]
      function localize(next: LocaleContext) {
        text = labels[next.language]
        input.setAttribute('aria-label', decimal ? text.sample : text.staff)
        cancel.textContent = text.cancel
        save.textContent = text.save
        showError()
      }
      function showError() {
        status.textContent =
          error === 'invalid' && decimal
            ? `${text.invalidSample} ${example}`
            : error
              ? text[error]
              : ''
      }
      function validate() {
        const value = parseNumber(input.value, locale.locale, kind)
        const valid = value !== undefined && (decimal || value >= 0)
        error = valid ? undefined : 'invalid'
        showError()
        input.setAttribute('aria-invalid', String(!valid))
        return valid ? value : undefined
      }
      input.oninput = validate
      input.onpaste = (event) => {
        if (!event.clipboardData) return
        event.preventDefault()
        const value = event.clipboardData.getData('text/plain')
        input.value = value.replace(/[\r\n]/g, ' ')
        validate()
      }
      fields.onkeydown = (event) => {
        if (event.key === 'Enter' && event.target === input) {
          event.preventDefault()
          save.click()
        }
        if (event.key === 'Escape' && !fields.disabled) {
          event.preventDefault()
          close()
        }
      }
      save.onclick = async () => {
        const value = validate()
        if (value === undefined || fields.disabled) return
        fields.disabled = true
        if (await commit(value)) {
          close()
          return
        }
        fields.disabled = false
        error = 'failed'
        status.textContent = text.failed
        input.focus()
      }
      localize(locale)
      validate()
      input.focus()
      input.select()
      return { localize, dispose: () => fields.remove() }
    },
  }
}
