import type { LocaleContext } from '@nubbist/contracts'
import type { Cell } from '@nubbist/table'

const labels = {
  en: {
    staff: 'Staff',
    cancel: 'Cancel',
    save: 'Save',
    invalid: 'Enter a non-negative whole number.',
    failed: 'Save not confirmed. Reload to check the stored value.',
  },
  it: {
    staff: 'Personale',
    cancel: 'Annulla',
    save: 'Salva',
    invalid: 'Inserisci un numero intero non negativo.',
    failed: 'Salvataggio non confermato. Ricarica per verificare il valore.',
  },
}

export function staffEditor(
  heading: string,
  staff: number,
  locale: LocaleContext,
  commit: (value: number) => Promise<boolean>,
): Cell['edit'] {
  return {
    heading,
    open(panel, close, paste) {
      const fields = document.createElement('fieldset')
      const input = document.createElement('input')
      input.inputMode = 'numeric'
      input.value = paste ?? String(staff)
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
        input.setAttribute('aria-label', text.staff)
        cancel.textContent = text.cancel
        save.textContent = text.save
        status.textContent = error ? text[error] : ''
      }
      function validate() {
        const raw = input.value.trim()
        const value = Number(raw)
        const valid = /^\d+$/.test(raw) && Number.isSafeInteger(value)
        error = valid ? undefined : 'invalid'
        status.textContent = error ? text[error] : ''
        input.setAttribute('aria-invalid', String(!valid))
        return valid ? value : undefined
      }
      input.oninput = validate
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
