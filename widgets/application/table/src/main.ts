import type { Course, LocaleContext } from '@nubbist/contracts'
import { type FieldPlugin, initialize, loadDuration } from '@nubbist/widget-sdk'
import './table.css'

const labels = {
  en: {
    safety: 'Safety',
    technical: 'Technical',
    course: 'Course',
    date: 'Start date',
    duration: 'Duration',
    unavailable: 'Editor unavailable',
  },
  it: {
    safety: 'Sicurezza',
    technical: 'Tecnica',
    course: 'Corso',
    date: 'Data di inizio',
    duration: 'Durata',
    unavailable: 'Editor non disponibile',
  },
}

async function start() {
  const field = loadDuration()
  let refresh: ((context: LocaleContext) => void) | undefined
  const sdk = await initialize((locale) => refresh?.(locale))
  const [rows, plugin] = await Promise.all([sdk.queryCourses(), field])
  const table = document.createElement('table')
  const header = table.createTHead().insertRow()
  for (let i = 0; i < 3; i++) header.append(document.createElement('th'))
  const body = table.createTBody()
  const dialog = document.createElement('dialog')
  dialog.addEventListener('cancel', (event) => event.preventDefault())
  const heading = document.createElement('strong')
  heading.id = 'duration-heading'
  dialog.setAttribute('aria-labelledby', heading.id)
  dialog.append(heading)
  document.body.replaceChildren(table, dialog)

  let editor: ReturnType<FieldPlugin<number>['edit']> | undefined
  const disposers: (() => void)[] = []
  function localize({ language, locale, timeZone }: LocaleContext) {
    document.documentElement.lang = language
    const text = labels[language]
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone })
    table.setAttribute('aria-label', text[sdk.config.group])
    header.cells[0].textContent = text.course
    header.cells[1].textContent = text.date
    header.cells[2].textContent = text.duration
    rows.forEach((course, i) => {
      const row = body.rows[i]
      row.cells[1].textContent = date.format(new Date(course.startsOn))
      const cell = row.cells[2]
      if (!plugin) cell.textContent = text.unavailable
      else if (!course.canEdit) {
        cell.querySelector('.read-only')?.setAttribute('aria-label', text.duration)
      }
    })
    editor?.localize(sdk.i18n)
  }

  function addCourse(course: Course) {
    const row = body.insertRow()
    const title = document.createElement('button')
    title.textContent = course.title
    title.setAttribute('aria-pressed', 'false')
    const name = document.createElement('small')
    name.textContent = course.employee
    row.insertCell().append(title, name)
    row.insertCell()
    const cell = row.insertCell()
    row.onclick = () => {
      for (const item of body.querySelectorAll('button[aria-pressed]')) {
        item.setAttribute('aria-pressed', String(item === title))
      }
      sdk.select(course.key)
    }
    if (!plugin) return
    const duration = document.createElement(course.canEdit ? 'button' : 'span')
    cell.append(duration)
    const emphasize = (seconds: number) => row.classList.toggle('excess', seconds > 28800)
    const context = () => ({ value: course.durationSeconds, i18n: sdk.i18n })
    let dispose = plugin.render(duration, context())
    disposers.push(() => dispose())
    emphasize(course.durationSeconds)
    duration.oncopy = (event) => {
      event.preventDefault()
      event.clipboardData?.setData('text/plain', plugin.toClipboard(course.durationSeconds))
    }
    if (!course.canEdit) {
      duration.className = 'read-only'
      duration.setAttribute('role', 'textbox')
      duration.setAttribute('aria-readonly', 'true')
      duration.tabIndex = 0
      return
    }

    const close = () => {
      editor?.dispose()
      editor = undefined
      dialog.close()
      emphasize(course.durationSeconds)
      duration.focus()
    }
    const edit = (paste?: string) => {
      heading.textContent = `${course.title} · ${course.employee}`
      dialog.showModal()
      editor = plugin.edit(
        dialog,
        {
          ...context(),
          change: emphasize,
          cancel: close,
          async commit(durationSeconds) {
            const ok = await sdk.updateDuration({
              key: course.key,
              expectedSeconds: course.durationSeconds,
              durationSeconds,
            })
            if (ok) {
              course.durationSeconds = durationSeconds
              dispose()
              dispose = plugin.render(duration, context())
              close()
            }
            return ok
          },
        },
        paste,
      )
    }
    duration.onclick = () => edit()
    duration.onpaste = (event) => {
      event.preventDefault()
      edit(event.clipboardData?.getData('text/plain') ?? '')
    }
  }

  rows.forEach(addCourse)
  refresh = localize
  localize(sdk.i18n)
  window.addEventListener(
    'pagehide',
    () => {
      editor?.dispose()
      for (const dispose of disposers) dispose()
    },
    { once: true },
  )
}

void start().catch(() => {
  /* Host handles session failures. */
})
