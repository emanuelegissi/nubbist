import type { Detail } from '@nubbist/contracts'
import { trainingExcess } from '@nubbist/contracts/training'
import { dateFormatter } from '@nubbist/i18n'
import { createCatalog } from '@nubbist/i18n/messages'
import { formatNumber, initialize, loadDuration } from '@nubbist/widget-sdk'
import './card.css'

import en from '../locales/en/card.json' with { type: 'json' }
import it from '../locales/it/card.json' with { type: 'json' }

const catalog = createCatalog('card', en, it)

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
    const t = catalog.getFixedT(i18n.language)
    document.documentElement.lang = i18n.language
    main.classList.toggle(
      'excess',
      typeof state === 'object' &&
        'durationSeconds' in state &&
        trainingExcess(state.durationSeconds) > 0,
    )
    if (typeof state === 'string') {
      main.textContent =
        sdk.config.group === 'units'
          ? { empty: t('unitEmpty'), loading: t('unitLoading'), failed: t('unitFailed') }[state]
          : t(state)
      return
    }
    const title = document.createElement('h1')
    title.textContent = 'name' in state ? state.name : state.title
    const fields = document.createElement('dl')
    function add(label: string, value: string) {
      const term = document.createElement('dt')
      term.textContent = label
      const data = document.createElement('dd')
      data.textContent = value
      fields.append(term, data)
      return data
    }
    if ('name' in state) {
      add(t('type'), state.type)
      add(t('staff'), formatNumber(state.staff, i18n.locale, 'integer'))
      main.replaceChildren(title, fields)
      return
    }
    add(t('date'), dateFormatter(i18n.locale, i18n.timeZone).format(new Date(state.startsOn)))
    add(t('employee'), state.employee)
    add(t('sample'), formatNumber(state.sample, i18n.locale, 'decimal'))
    const duration = add(t('duration'), t('unavailable'))
    main.replaceChildren(title, fields)
    cleanup = plugin?.render(duration, { value: state.durationSeconds, i18n })
  }
  plugin = await field
  render()
  window.addEventListener('pagehide', () => cleanup?.(), { once: true })
}

void start()
