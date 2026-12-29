import { type LocaleContext, unitLimit } from '@nubbist/contracts'
import { type Cell, Grid } from '@nubbist/table'
import { formatNumber, initialize, numberEditor, type WidgetContext } from '@nubbist/widget-sdk'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { branches, hierarchy, type TreeRow, visibleRows } from './hierarchy'

import './tree.css'

const labels = {
  en: {
    columns: ['Unit', 'Type', 'Staff'],
    tree: 'Tree',
    flat: 'Flat',
    expand: 'Expand all',
    collapse: 'Collapse all',
    level: 'Level',
    expanded: 'expanded',
    collapsed: 'collapsed',
    hint: 'Use ← and → on a branch. Press Enter on staff to edit.',
    flatHint: 'Press Enter on staff to edit.',
    limit: `Tree view requires all units (up to ${unitLimit}). Use the standard Table for larger datasets.`,
    invalid: 'Cannot display this hierarchy.',
  },
  it: {
    columns: ['Unità', 'Tipo', 'Personale'],
    tree: 'Albero',
    flat: 'Elenco',
    expand: 'Espandi tutto',
    collapse: 'Comprimi tutto',
    level: 'Livello',
    expanded: 'espanso',
    collapsed: 'compresso',
    hint: 'Usa ← e → sui rami. Premi Invio sul personale per modificare.',
    flatHint: 'Premi Invio sul personale per modificare.',
    limit: `L’albero richiede tutte le unità (massimo ${unitLimit}). Usa la tabella standard per più dati.`,
    invalid: 'Impossibile visualizzare questa gerarchia.',
  },
}

function TreeTable({
  initial,
  sdk,
  locale,
}: {
  initial: TreeRow[]
  sdk: WidgetContext
  locale: LocaleContext
}) {
  const text = labels[locale.language]
  const [rows, setRows] = useState(initial)
  const [flat, setFlat] = useState(false)
  const [expanded, setExpanded] = useState(() => branches(initial, 2))
  const [selected, setSelected] = useState<string | null>(null)
  const visible = flat ? rows : visibleRows(rows, expanded)
  function showTree() {
    const next = new Set(expanded)
    let parent = rows.find((row) => row.key === selected)?.parentId
    while (parent) {
      next.add(parent)
      parent = rows.find((row) => row.key === parent)?.parentId
    }
    setExpanded(next)
    setFlat(false)
  }
  function cell(row: TreeRow, x: number): Cell {
    if (x === 1) return { text: row.type }
    if (x === 2)
      return {
        text: formatNumber(row.staff, locale.locale, 'integer'),
        right: true,
        edit: numberEditor('integer', row.name, row.staff, locale, async (staff) => {
          const ok = await sdk.updateStaff({ key: row.key, expectedStaff: row.staff, staff })
          if (ok)
            setRows((current) =>
              current.map((item) => (item.key === row.key ? { ...item, staff } : item)),
            )
          return ok
        }),
      }
    if (flat) return { text: row.name }
    const open = expanded.has(row.key)
    return {
      text: row.name,
      indent: 16 * row.depth + (row.branch ? 0 : 20),
      bold: row.branch,
      prefix: row.branch
        ? {
            symbol: open ? '▼' : '▶',
            keys: ['Enter', ' ', open ? 'ArrowLeft' : 'ArrowRight'],
            activate() {
              const next = new Set(expanded)
              if (open) next.delete(row.key)
              else next.add(row.key)
              setExpanded(next)
            },
          }
        : undefined,
    }
  }
  const active = visible.find((row) => row.key === selected)
  let hint = flat ? text.flatHint : text.hint
  if (!flat && active) {
    hint = `${active.name} · ${text.level} ${active.depth + 1}`
    if (active.branch) hint += ` · ${expanded.has(active.key) ? text.expanded : text.collapsed}`
  }
  const columns = text.columns.map((title, i) => ({ title, width: [288, 138, 104][i] }))
  return (
    <>
      <div className="toolbar">
        <button type="button" aria-pressed={!flat} onClick={showTree}>
          {text.tree}
        </button>
        <button type="button" aria-pressed={flat} onClick={() => setFlat(true)}>
          {text.flat}
        </button>
        <button type="button" disabled={flat} onClick={() => setExpanded(branches(rows))}>
          {text.expand}
        </button>
        <button type="button" disabled={flat} onClick={() => setExpanded(new Set())}>
          {text.collapse}
        </button>
      </div>
      <div className="grid">
        <Grid
          rows={visible}
          columns={columns}
          cell={cell}
          onSelect={(key) => {
            setSelected(key)
            sdk.select(key)
          }}
          locale={locale}
          hint={hint}
        />
      </div>
    </>
  )
}

async function start() {
  const element = document.createElement('div')
  element.id = 'root'
  document.body.append(element)
  const root = createRoot(element)
  let render: (() => void) | undefined
  const sdk = await initialize(() => render?.())
  const result = hierarchy(await sdk.queryUnits())
  render = () => {
    const locale = sdk.i18n
    document.documentElement.lang = locale.language
    root.render(
      typeof result === 'string' ? (
        <p role="alert">{labels[locale.language][result]}</p>
      ) : (
        <TreeTable initial={result} sdk={sdk} locale={locale} />
      ),
    )
  }
  render()
  window.addEventListener('pagehide', () => root.unmount(), { once: true })
}

void start()
