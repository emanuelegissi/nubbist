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
import type { LocaleContext } from '@nubbist/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './grid.css'

export type Cell = {
  text: string
  right?: boolean
  background?: string
  bold?: boolean
  clipboard?: string | null
  indent?: number
  prefix?: { symbol: string; keys: string[]; activate(): void }
  edit?: {
    heading: string
    open(
      panel: HTMLElement,
      close: () => void,
      paste?: string,
    ): { localize(locale: LocaleContext): void; dispose(): void }
  }
}
type Props<Row> = {
  rows: readonly Row[]
  columns: readonly { title: string; width: number }[]
  cell(row: Row, column: number): Cell
  onSelect(key: string | null): void
  locale: LocaleContext
  hint: string
}

type GridText = TextCell & { prefix?: Cell['prefix'] }
function prefixAt(cell: GridText, x: number) {
  const offset = x - (cell.themeOverride?.cellHorizontalPadding ?? 0)
  return offset >= -6 && offset <= 16 ? cell.prefix : undefined
}
const renderer: typeof textCellRenderer = {
  ...textCellRenderer,
  onSelect({ cell, posX, preventDefault }) {
    if (prefixAt(cell, posX)) preventDefault()
  },
  onClick({ cell, posX, preventDefault }) {
    const action = prefixAt(cell, posX)
    if (action) {
      preventDefault()
      action.activate()
    }
    return undefined
  },
}
// Glide dispatches each built-in renderer by kind, but its prop expects the union.
const renderers = [
  renderer,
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

export function Grid<Row extends { key: string }>({
  rows,
  columns,
  cell,
  onSelect,
  locale,
  hint,
}: Props<Row>) {
  const grid = useRef<DataEditorRef>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const editor = useRef<ReturnType<NonNullable<Cell['edit']>['open']>>()
  const [widths, setWidths] = useState(() => columns.map((c) => c.width))
  const [selected, setSelected] = useState<{ key: string; column?: number }>()
  const sized = columns.map(({ title }, i) => ({ title, width: widths[i] }))
  useEffect(() => {
    if (selected && !rows.some((row) => row.key === selected.key)) {
      setSelected(undefined)
      onSelect(null)
    }
  }, [rows, selected, onSelect])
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
      if (selected) onSelect(null)
      return
    }
    if (!rows[y]) return
    const key = rows[y].key
    setSelected({ key, column: next.current?.cell[0] })
    if (key !== selected?.key) onSelect(key)
  }

  const getCellContent = useCallback(
    ([x, y]: Item): GridText => {
      const value = cell(rows[y], x)
      const marker = value.prefix ? `${value.prefix.symbol}  ` : ''
      return {
        kind: GridCellKind.Text,
        data: value.text,
        displayData: marker + value.text,
        readonly: !value.edit,
        allowOverlay: false,
        contentAlign: value.right ? 'right' : 'left',
        prefix: value.prefix,
        themeOverride: {
          ...(value.background ? { bgCell: value.background } : {}),
          baseFontStyle: value.bold ? 'bold 14px' : '14px',
          cellHorizontalPadding: 8 + (value.indent ?? 0),
        },
      }
    },
    [rows, cell],
  )

  const edit = useCallback(
    ([x, y]: Item, paste?: string) => {
      const panel = dialog.current
      const action = rows[y] && cell(rows[y], x).edit
      if (!panel || panel.open || !action) return
      const close = () => {
        editor.current?.dispose()
        editor.current = undefined
        panel.close()
        // Glide may still hold the canvas focus ref if activation preceded
        // its debounced accessibility tree update.
        const active = document.querySelector<HTMLElement>('[role=gridcell][aria-selected=true]')
        if (active) active.focus({ preventScroll: true })
        else grid.current?.focus()
      }
      const heading = document.createElement('strong')
      heading.id = 'cell-heading'
      heading.textContent = action.heading
      panel.replaceChildren(heading)
      panel.showModal()

      editor.current = action.open(panel, close, paste)
    },
    [cell, rows],
  )
  useEffect(() => {
    editor.current?.localize(locale)
  }, [locale])
  useEffect(() => () => editor.current?.dispose(), [])
  useEffect(() => {
    const current = selection.current?.cell
    if (!current) return
    const [x, y] = current
    const value = cell(rows[y], x)
    function copy(event: ClipboardEvent) {
      if (editor.current || !event.clipboardData || value.clipboard === null) return
      event.preventDefault()
      event.clipboardData.setData('text/plain', value.clipboard ?? value.text)
    }
    function paste(event: ClipboardEvent) {
      if (editor.current || !value.edit || !event.clipboardData) return
      event.preventDefault()
      edit([x, y], event.clipboardData.getData('text/plain'))
    }
    document.addEventListener('copy', copy)
    document.addEventListener('paste', paste)
    return () => {
      document.removeEventListener('copy', copy)
      document.removeEventListener('paste', paste)
    }
  }, [selection, rows, edit, cell])

  return (
    <>
      <DataEditorCore
        ref={grid}
        width="100%"
        height="calc(100% - 34px)"
        columns={sized}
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
        onKeyDown={(event) => {
          const current = selection.current?.cell
          if (!current) return
          const action = cell(rows[current[1]], current[0]).prefix
          if (action?.keys.includes(event.key)) {
            event.cancel()
            event.preventDefault()
            action.activate()
          }
        }}
        onCellActivated={edit}
      />
      <div className="hint" role="status">
        {hint}
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="cell-heading"
        onCancel={(event) => event.preventDefault()}
      />
    </>
  )
}
