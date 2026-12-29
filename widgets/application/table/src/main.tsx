import type { Course, LocaleContext } from '@nubbist/contracts'
import { trainingExcess } from '@nubbist/contracts/training'
import { type Cell, Grid } from '@nubbist/table'
import {
  type FieldPlugin,
  formatNumber,
  initialize,
  loadDuration,
  numberEditor,
  type WidgetContext,
} from '@nubbist/widget-sdk'
import { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'

const labels = {
  en: {
    columns: ['Course', 'Employee', 'Duration', 'Start date', 'Sample'],
    unavailable: 'Editor unavailable',
    hint: 'Double-click Duration or Sample, or press Enter to edit.',
  },
  it: {
    columns: ['Corso', 'Dipendente', 'Durata', 'Data di inizio', 'Esempio'],
    unavailable: 'Editor non disponibile',
    hint: 'Doppio clic su Durata o Esempio, o Invio per modificare.',
  },
}
type Props = {
  sdk: WidgetContext
  rows: Course[]
  plugin?: FieldPlugin<number>
  locale: LocaleContext
}

function Table({ sdk, rows: initialRows, plugin, locale }: Props) {
  const [rows, setRows] = useState(initialRows)
  const [draft, setDraft] = useState<{ key: string; seconds: number }>()
  const text = labels[locale.language]
  const dates = useMemo(
    () =>
      new Intl.DateTimeFormat(locale.locale, { dateStyle: 'medium', timeZone: locale.timeZone }),
    [locale],
  )

  function cell(row: Course, x: number): Cell {
    const seconds = draft?.key === row.key ? draft.seconds : row.durationSeconds
    const excess = trainingExcess(seconds) > 0
    const background = excess ? '#fff2d8' : undefined
    if (x === 0) return { text: row.title, background }
    if (x === 1) return { text: row.employee, background }
    if (x === 3) return { text: dates.format(new Date(row.startsOn)), background }
    if (x === 4)
      return {
        text: formatNumber(row.sample, locale.locale, 'decimal'),
        right: true,
        background,
        edit: row.canEdit
          ? numberEditor('decimal', row.title, row.sample, locale, async (sample) => {
              const ok = await sdk.updateSample({
                key: row.key,
                expectedSample: row.sample,
                sample,
              })
              if (ok)
                setRows((current) =>
                  current.map((item) => (item.key === row.key ? { ...item, sample } : item)),
                )
              return ok
            })
          : undefined,
      }
    if (!plugin) return { text: text.unavailable, background, clipboard: null }
    const value: Cell = {
      text: plugin.format(row.durationSeconds),
      right: true,
      background,
      bold: excess,
      clipboard: plugin.toClipboard(row.durationSeconds),
    }
    if (row.canEdit)
      value.edit = {
        heading: `${row.title} · ${row.employee}`,
        open(panel, close, paste) {
          if (paste !== undefined) {
            try {
              paste = plugin.format(plugin.fromClipboard(paste))
            } catch {
              /* Let the editor explain invalid text. */
            }
          }
          function finish() {
            setDraft(undefined)
            close()
          }
          return plugin.edit(
            panel,
            {
              i18n: sdk.i18n,
              value: row.durationSeconds,
              change: (seconds) => setDraft({ key: row.key, seconds }),
              cancel: finish,
              async commit(durationSeconds) {
                const ok = await sdk.updateDuration({
                  key: row.key,
                  expectedSeconds: row.durationSeconds,
                  durationSeconds,
                })
                if (ok) {
                  setRows((current) =>
                    current.map((course) =>
                      course.key === row.key ? { ...course, durationSeconds } : course,
                    ),
                  )
                  finish()
                }
                return ok
              },
            },
            paste,
          )
        },
      }
    return value
  }
  const columns = text.columns.map((title, i) => ({ title, width: [138, 112, 102, 124, 120][i] }))
  return (
    <Grid
      rows={rows}
      columns={columns}
      cell={cell}
      onSelect={sdk.select}
      locale={locale}
      hint={plugin ? text.hint : text.unavailable}
    />
  )
}

async function start() {
  const field = loadDuration()
  const element = document.createElement('div')
  element.id = 'root'
  document.body.append(element)
  const root = createRoot(element)
  let render: (() => void) | undefined
  const sdk = await initialize(() => render?.())
  const [rows, plugin] = await Promise.all([sdk.queryCourses(), field])
  render = () => {
    document.documentElement.lang = sdk.i18n.language
    root.render(<Table rows={rows} sdk={sdk} plugin={plugin} locale={sdk.i18n} />)
  }
  render()
  window.addEventListener('pagehide', () => root.unmount(), { once: true })
}

void start()
