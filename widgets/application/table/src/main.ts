import type { Course, LocaleContext } from '@nubbist/contracts'
import { initialize } from '@nubbist/widget-sdk'
import './table.css'

const labels = {
  en: { safety: 'Safety', technical: 'Technical', course: 'Course', date: 'Start date' },
  it: { safety: 'Sicurezza', technical: 'Tecnica', course: 'Corso', date: 'Data di inizio' },
}

async function start() {
  let rows: Course[] = []
  let selected: string | undefined
  const sdk = await initialize(render)
  rows = await sdk.queryCourses()
  render(sdk.i18n)

  function render({ language, locale, timeZone }: LocaleContext) {
    document.documentElement.lang = language
    const text = labels[language]
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone })
    const table = document.createElement('table')
    table.setAttribute('aria-label', text[sdk.config.group])
    const header = table.createTHead().insertRow()
    for (const label of [text.course, text.date]) {
      const th = document.createElement('th')
      th.textContent = label
      header.append(th)
    }
    const body = table.createTBody()
    for (const course of rows) {
      const row = body.insertRow()
      const button = document.createElement('button')
      button.textContent = course.title
      button.setAttribute('aria-pressed', String(selected === course.key))
      row.insertCell().append(button)
      row.insertCell().textContent = date.format(new Date(course.startsOn))
      row.onclick = () => {
        selected = course.key
        for (const item of body.querySelectorAll('button')) {
          item.setAttribute('aria-pressed', String(item === button))
        }
        sdk.select(course.key)
      }
    }
    document.body.replaceChildren(table)
  }
}

void start().catch(() => {
  /* Host handles session failures. */
})
