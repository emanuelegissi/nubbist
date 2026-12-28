import { trainingExcess } from '@nubbist/contracts/training'
import type { FieldPlugin } from '@nubbist/widget-sdk/field'

const messages = {
  en: {
    label: 'Duration (HH:MM)',
    save: 'Save',
    cancel: 'Cancel',
    excess: 'Over 8 hours',
    empty: 'Enter a duration.',
    positive: 'Enter a duration greater than zero.',
    format: 'Use HH:MM, for example 08:30.',
    range: 'Duration is too large.',
    failed: 'Save not confirmed. Reload to check the stored value.',
  },
  it: {
    label: 'Durata (HH:MM)',
    save: 'Salva',
    cancel: 'Annulla',
    excess: 'Oltre 8 ore',
    empty: 'Inserisci una durata.',
    positive: 'Inserisci una durata maggiore di zero.',
    format: 'Usa HH:MM, ad esempio 08:30.',
    range: 'Durata troppo elevata.',
    failed: 'Salvataggio non confermato. Ricarica per verificare il valore salvato.',
  },
}

function format(seconds: number) {
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds % 60)
    throw new RangeError('precision')
  const minutes = seconds / 60
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function parse(text: string) {
  const value = text.trim()
  if (!value) throw new Error('empty')
  const match = /^(\d+):([0-5]\d)$/.exec(value)
  if (!match) throw new Error('format')
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60
  if (!Number.isSafeInteger(seconds)) throw new RangeError('range')
  if (!seconds) throw new Error('positive')
  return seconds
}

export const trainingDuration: FieldPlugin<number> = {
  format,
  parse,
  toClipboard: format,
  fromClipboard: parse,
  render(element, context) {
    element.textContent = format(context.value)
    return () => {
      element.textContent = ''
    }
  },
  edit(element, context, paste) {
    const controller = new AbortController()
    const { signal } = controller
    let text = messages[context.i18n.language]
    let saving = false
    let failed = false
    const input = document.createElement('input')
    input.type = 'text'
    // Single-line inputs strip newlines. Never join separate clipboard rows into a valid time.
    const singleLine = (text: string) => text.replace(/[\r\n]/g, ' ')
    input.value = paste === undefined ? format(context.value) : singleLine(paste)
    input.autocomplete = 'off'
    input.setAttribute('aria-describedby', 'duration-hint')
    const hint = document.createElement('div')
    hint.id = 'duration-hint'
    hint.setAttribute('role', 'status')
    const controls = document.createElement('fieldset')
    function button(label: string, action: () => void) {
      const item = document.createElement('button')
      item.type = 'button'
      item.textContent = label
      item.addEventListener('click', action, { signal })
      return item
    }
    function validate() {
      try {
        const value = parse(input.value)
        input.setAttribute('aria-invalid', 'false')
        const excess = trainingExcess(value)
        hint.textContent = failed ? text.failed : excess ? `${text.excess}: ${format(excess)}` : ''
        context.change(value)
        return value
      } catch (error) {
        input.setAttribute('aria-invalid', 'true')
        const code = error instanceof Error ? error.message : 'format'
        hint.textContent = text[code as keyof typeof text]
        return undefined
      }
    }
    function change(value: string) {
      input.value = value
      failed = false
      validate()
    }
    function adjust(step: number) {
      const value = /^0+:00$/.test(input.value.trim()) ? 0 : validate()
      if (value === undefined) return
      const next = value + step * 900
      if (!Number.isSafeInteger(next)) {
        hint.textContent = text.range
        return
      }
      change(next <= 0 ? '00:00' : format(next))
    }
    async function commit() {
      const value = validate()
      if (value === undefined || saving) return
      saving = controls.disabled = true
      const ok = await context.commit(value)
      if (signal.aborted) return
      saving = controls.disabled = false
      if (!ok) {
        failed = true
        validate()
        input.focus()
      }
    }
    const save = button('', commit)
    const cancel = button('', context.cancel)
    const line = document.createElement('div')
    line.append(
      button('−15', () => adjust(-1)),
      input,
      button('+15', () => adjust(1)),
    )
    const presets = document.createElement('div')
    for (const hours of [4, 6, 8, 10]) {
      const label = format(hours * 3600)
      presets.append(button(label, () => change(label)))
    }
    const actions = document.createElement('div')
    actions.append(cancel, save)
    controls.append(line, presets, hint, actions)
    element.append(controls)
    input.addEventListener(
      'input',
      () => {
        failed = false
        validate()
      },
      { signal },
    )
    input.addEventListener(
      'paste',
      (event) => {
        event.preventDefault()
        change(singleLine(event.clipboardData?.getData('text/plain') ?? ''))
      },
      { signal },
    )
    controls.addEventListener(
      'keydown',
      (event) => {
        if (saving) return
        if (event.key === 'Escape') context.cancel()
        if (event.key === 'Enter' && event.target === input) commit()
      },
      { signal },
    )
    function localize(i18n: typeof context.i18n) {
      text = messages[i18n.language]
      input.setAttribute('aria-label', text.label)
      save.textContent = text.save
      cancel.textContent = text.cancel
      validate()
    }
    localize(context.i18n)
    input.focus()
    input.select()
    return {
      localize,
      dispose() {
        controller.abort()
        controls.remove()
      },
    }
  },
}
