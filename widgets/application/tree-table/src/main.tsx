import { type LocaleContext, unitLimit } from '@nubbist/contracts'
import { createCatalog } from '@nubbist/i18n/messages'
import { type Cell, Grid } from '@nubbist/table'
import { formatNumber, initialize, numberEditor, type WidgetContext } from '@nubbist/widget-sdk'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { branches, hierarchy, type TreeRow, visibleRows } from './hierarchy'

import './tree.css'

import en from '../locales/en/tree.json' with { type: 'json' }
import it from '../locales/it/tree.json' with { type: 'json' }

const catalog = createCatalog('tree', en, it)

function TreeTable({
  initial,
  sdk,
  locale,
}: {
  initial: TreeRow[]
  sdk: WidgetContext
  locale: LocaleContext
}) {
  const t = catalog.getFixedT(locale.language)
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
  let hint = flat ? t('flatHint') : t('hint')
  if (!flat && active) {
    hint = `${active.name} · ${t('level')} ${active.depth + 1}`
    if (active.branch) hint += ` · ${expanded.has(active.key) ? t('expanded') : t('collapsed')}`
  }
  const columns = (t('columns', { returnObjects: true }) as string[]).map((title, i) => ({
    title,
    width: [288, 138, 104][i],
  }))
  return (
    <>
      <div className="toolbar">
        <button type="button" aria-pressed={!flat} onClick={showTree}>
          {t('tree')}
        </button>
        <button type="button" aria-pressed={flat} onClick={() => setFlat(true)}>
          {t('flat')}
        </button>
        <button type="button" disabled={flat} onClick={() => setExpanded(branches(rows))}>
          {t('expand')}
        </button>
        <button type="button" disabled={flat} onClick={() => setExpanded(new Set())}>
          {t('collapse')}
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
        <p role="alert">{catalog.t(result, { lng: locale.language, limit: unitLimit })}</p>
      ) : (
        <TreeTable initial={result} sdk={sdk} locale={locale} />
      ),
    )
  }
  render()
  window.addEventListener('pagehide', () => root.unmount(), { once: true })
}

void start()
