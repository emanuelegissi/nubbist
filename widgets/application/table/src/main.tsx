import {
  CompactSelection,
  DataEditorCore,
  type DataEditorCoreProps,
  type DataEditorRef,
  type DrawCellCallback,
  GridCellKind,
  type GridSelection,
  ImageWindowLoaderImpl,
  type Item,
  loadingCellRenderer,
  markerCellRenderer,
  type TextCell,
  textCellRenderer,
} from '@glideapps/glide-data-grid'
import type { Course, LocaleContext } from '@nubbist/contracts'
import { trainingExcess } from '@nubbist/contracts/training'
import { type FieldPlugin, initialize, loadDuration, type WidgetContext } from '@nubbist/widget-sdk'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './table.css'

const labels = {
  en: {
    columns: ['Course', 'Employee', 'Duration', 'Start date'],
    unavailable: 'Editor unavailable',
    hint: 'Double-click a duration or press Enter to edit.',
  },
  it: {
    columns: ['Corso', 'Dipendente', 'Durata', 'Data di inizio'],
    unavailable: 'Editor non disponibile',
    hint: 'Doppio clic sulla durata o Invio per modificare.',
  },
}
const durationColumn = 2
// Glide dispatches each built-in renderer by kind, but its prop expects the union.
const renderers = [
  textCellRenderer,
  markerCellRenderer,
  loadingCellRenderer,
] as DataEditorCoreProps['renderers']

// Draw the lock locally without requesting a font or image inside the sandbox.
const drawCell: DrawCellCallback = ({ ctx, cell, rect }, drawContent) => {
  drawContent()
  if (cell.kind !== GridCellKind.Text || cell.contentAlign !== 'right' || !cell.readonly) return
  const x = rect.x + 14
  const y = rect.y + rect.height / 2
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle = '#705f67'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(x, y - 2, 3, Math.PI, 0)
  ctx.stroke()
  ctx.fillRect(x - 5, y - 2, 10, 8)
  ctx.restore()
}
const images = new ImageWindowLoaderImpl()
const empty = CompactSelection.empty()
const theme = {
  accentColor: '#b52d42',
  accentLight: '#fce8eb',
  bgHeader: '#fff8f4',
  textDark: '#301d29',
  textHeader: '#705f67',
  borderColor: '#efe3df',
  fontFamily: 'system-ui, sans-serif',
  baseFontStyle: '14px',
  headerFontStyle: '600 13px',
}

type Props = {
  sdk: WidgetContext
  rows: Course[]
  plugin?: FieldPlugin<number>
  locale: LocaleContext
}

function Table({ sdk, rows: initialRows, plugin, locale }: Props) {
  const [rows, setRows] = useState(initialRows)
  const grid = useRef<DataEditorRef>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const editor = useRef<ReturnType<FieldPlugin<number>['edit']> | undefined>()
  const [widths, setWidths] = useState([138, 112, 102, 124])
  const [selected, setSelected] = useState<{ key: string; column?: number }>()
  const [draft, setDraft] = useState<{ key: string; seconds: number }>()
  const text = labels[locale.language]
  const columns = useMemo(
    () => text.columns.map((title, i) => ({ title, width: widths[i] })),
    [text, widths],
  )
  const dates = useMemo(
    () =>
      new Intl.DateTimeFormat(locale.locale, { dateStyle: 'medium', timeZone: locale.timeZone }),
    [locale],
  )
  const selection = useMemo<GridSelection>(() => {
    const y = rows.findIndex((row) => row.key === selected?.key)
    const x = selected?.column
    if (y < 0) return { rows: empty, columns: empty }
    if (x === undefined) return { rows: CompactSelection.fromSingleSelection(y), columns: empty }
    return {
      rows: empty,
      columns: empty,
      current: { cell: [x, y], range: { x, y, width: 1, height: 1 }, rangeStack: [] },
    }
  }, [selected, rows])

  function select(next: GridSelection) {
    const y = next.current?.cell[1] ?? next.rows.first()
    if (y === undefined) {
      setSelected(undefined)
      if (selected) sdk.select(null)
      return
    }
    if (!rows[y]) return
    const key = rows[y].key
    setSelected({ key, column: next.current?.cell[0] })
    if (key !== selected?.key) sdk.select(key)
  }

  const getCellContent = useCallback(
    ([x, y]: Item): TextCell => {
      const row = rows[y]
      const duration = x === durationColumn
      const value =
        x === 0
          ? row.title
          : x === 1
            ? row.employee
            : duration
              ? (plugin?.format(row.durationSeconds) ?? text.unavailable)
              : dates.format(new Date(row.startsOn))
      const seconds = draft?.key === row.key ? draft.seconds : row.durationSeconds
      return {
        kind: GridCellKind.Text,
        data: value,
        displayData: value,
        readonly: !duration || !row.canEdit || !plugin,
        allowOverlay: false,
        contentAlign: duration && plugin ? 'right' : 'left',
        themeOverride: trainingExcess(seconds)
          ? { bgCell: '#fff2d8', baseFontStyle: duration ? 'bold 14px' : '14px' }
          : undefined,
      }
    },
    [rows, plugin, dates, text, draft],
  )

  const edit = useCallback(
    ([x, y]: Item, paste?: string) => {
      const row = rows[y]
      const panel = dialog.current
      if (!panel || panel.open || !plugin || x !== durationColumn || !row?.canEdit) return
      const close = () => {
        editor.current?.dispose()
        editor.current = undefined
        panel.close()
        setDraft(undefined)
        // Glide may still hold the canvas focus ref if activation preceded
        // its debounced accessibility tree update.
        const active = document.querySelector<HTMLElement>('[role=gridcell][aria-selected=true]')
        if (active) active.focus({ preventScroll: true })
        else grid.current?.focus()
      }
      const heading = document.createElement('strong')
      heading.id = 'duration-heading'
      heading.textContent = `${row.title} · ${row.employee}`
      panel.replaceChildren(heading)
      panel.showModal()
      editor.current = plugin.edit(
        panel,
        {
          i18n: sdk.i18n,
          value: row.durationSeconds,
          change: (seconds) => setDraft({ key: row.key, seconds }),
          cancel: close,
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
              close()
            }
            return ok
          },
        },
        paste,
      )
    },
    [plugin, rows, sdk],
  )

  useEffect(() => {
    editor.current?.localize(locale)
  }, [locale])
  useEffect(() => () => editor.current?.dispose(), [])
  useEffect(() => {
    const cell = selection.current?.cell
    if (!cell) return
    const [x, y] = cell
    const row = rows[y]
    function copy(event: ClipboardEvent) {
      if (editor.current || !event.clipboardData || (x === durationColumn && !plugin)) return
      event.preventDefault()
      const value =
        x === durationColumn && plugin
          ? plugin.toClipboard(row.durationSeconds)
          : getCellContent([x, y]).data
      event.clipboardData.setData('text/plain', value)
    }
    function paste(event: ClipboardEvent) {
      if (editor.current || !plugin || !event.clipboardData || !row.canEdit || x !== durationColumn)
        return
      event.preventDefault()
      const raw = event.clipboardData.getData('text/plain')
      let value = raw
      try {
        value = plugin.format(plugin.fromClipboard(raw))
      } catch {
        /* Let the editor explain invalid text. */
      }
      edit([x, y], value)
    }
    document.addEventListener('copy', copy)
    document.addEventListener('paste', paste)
    return () => {
      document.removeEventListener('copy', copy)
      document.removeEventListener('paste', paste)
    }
  }, [selection, rows, edit, getCellContent, plugin])

  return (
    <>
      <DataEditorCore
        ref={grid}
        width="100%"
        height="calc(100% - 34px)"
        columns={columns}
        rows={rows.length}
        renderers={renderers}
        imageWindowLoader={images}
        theme={theme}
        getCellContent={getCellContent}
        gridSelection={selection}
        onGridSelectionChange={select}
        drawCell={drawCell}
        rowMarkers={{ kind: 'both', width: 36 }}
        rowSelect="single"
        columnSelect="none"
        rangeSelect="cell"
        minColumnWidth={90}
        rowHeight={48}
        headerHeight={40}
        smoothScrollX
        smoothScrollY
        onColumnResize={(_, width, index) =>
          setWidths((old) => old.map((w, i) => (i === index ? width : w)))
        }
        keybindings={{ copy: false, paste: false, cut: false, delete: false, search: false }}
        onCellActivated={edit}
      />
      <div className="hint" role="status">
        {plugin ? text.hint : text.unavailable}
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="duration-heading"
        onCancel={(event) => event.preventDefault()}
      />
    </>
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
