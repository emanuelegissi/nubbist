import type { Detail } from '@nubbist/contracts'
import { trainingExcess } from '@nubbist/contracts/training'
import { initialize, loadDuration } from '@nubbist/widget-sdk'
import './card.css'

const messages = {
  en: {
    empty: 'Select a course to see its details.',
    loading: 'Loading course…',
    failed: 'Course unavailable.',
    date: 'Start date',
    employee: 'Employee',
    duration: 'Duration',
    unavailable: 'Duration unavailable',
  },
  it: {
    empty: 'Seleziona un corso per visualizzarne i dettagli.',
    loading: 'Caricamento del corso…',
    failed: 'Corso non disponibile.',
    date: 'Data di inizio',
    employee: 'Dipendente',
    duration: 'Durata',
    unavailable: 'Durata non disponibile',
  },
}

const main = document.createElement('main')
main.setAttribute('aria-live', 'polite')
document.body.append(main)
let state: 'empty' | 'loading' | 'failed' | Detail = 'empty'
let cleanup: (() => void) | undefined
const field = loadDuration()

async function start() {
  const sdk = await initialize(render, (key) => {
    state = key ? 'loading' : 'empty'
    render()
    if (key)
      sdk.queryRecord(key, (record) => {
        state = record ?? 'failed'
        render()
      })
  })
  let plugin: Awaited<typeof field>
  function render() {
    cleanup?.()
    cleanup = undefined
    const { i18n } = sdk
    const text = messages[i18n.language]
    document.documentElement.lang = i18n.language
    main.classList.toggle(
      'excess',
      typeof state === 'object' && trainingExcess(state.durationSeconds) > 0,
    )
    if (typeof state === 'string') {
      main.textContent = text[state]
      return
    }
    const title = document.createElement('h1')
    title.textContent = state.title
    const fields = document.createElement('dl')
    function add(label: string, value: string) {
      const term = document.createElement('dt')
      term.textContent = label
      const data = document.createElement('dd')
      data.textContent = value
      fields.append(term, data)
      return data
    }
    add(
      text.date,
      new Intl.DateTimeFormat(i18n.locale, { dateStyle: 'medium', timeZone: i18n.timeZone }).format(
        new Date(state.startsOn),
      ),
    )
    add(text.employee, state.employee)
    const duration = add(text.duration, text.unavailable)
    main.replaceChildren(title, fields)
    cleanup = plugin?.render(duration, { value: state.durationSeconds, i18n })
  }
  plugin = await field
  render()
  window.addEventListener('pagehide', () => cleanup?.(), { once: true })
}

void start()
