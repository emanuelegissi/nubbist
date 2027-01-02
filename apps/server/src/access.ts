import { pageViewRules } from '@nubbist/contracts/admin'
import type { CellState } from '@nubbist/contracts/codecs'
import type { Home } from './sessions.ts'

type Subject = { type: 'authenticated' } | { type: 'user' | 'group'; id: string }
type Target = {
  documentId: string
  resource:
    | { type: 'page' | 'widget' | 'action' | 'entity'; id: string }
    | { type: 'field'; entityId: string; id: string }
  operation: string
}
type Rule = Target & {
  subject: Subject
  effect: 'allow' | 'deny'
  // Only IDs retained by compareSchema for this grant and operation.
  approvedFieldIds?: readonly string[]
  condition?: () => boolean | null
}

function matchesResource(rule: Rule, target: Target['resource']) {
  const resource = rule.resource
  if (target.type !== 'field') return resource.type === target.type && resource.id === target.id
  if (resource.type === 'field')
    return resource.entityId === target.entityId && resource.id === target.id
  if (resource.type !== 'entity' || resource.id !== target.entityId) return false
  // Entity denials cover every field. Approvals belong to one grant.
  return (
    rule.effect === 'deny' ||
    (Array.isArray(rule.approvedFieldIds) && rule.approvedFieldIds.includes(target.id))
  )
}

// Synthetic only. The caller supplies one admitted principal, complete group
// membership and conditions bound to the current evaluation context.
export function allows(
  userId: string,
  groups: ReadonlySet<string>,
  target: Target,
  rules: readonly Rule[],
): boolean {
  if (!userId || !target.documentId || !target.resource.id || !target.operation) return false
  const targetResource = target.resource
  if (targetResource.type === 'field' && !targetResource.entityId) return false
  let granted = false
  for (const rule of rules) {
    if (rule.documentId !== target.documentId || rule.operation !== target.operation) continue
    if (!matchesResource(rule, targetResource)) continue

    const { subject, effect, condition } = rule
    switch (subject.type) {
      case 'user':
        if (subject.id !== userId) continue
        break
      case 'group':
        if (!groups.has(subject.id)) continue
        break
      case 'authenticated':
        break
      default:
        return false
    }

    let match: boolean | null
    try {
      match = condition === undefined ? true : condition()
    } catch {
      return false
    }
    if (match !== true && match !== false && match !== null) return false
    if (effect === 'deny') {
      if (match !== false) return false
    } else if (effect === 'allow') {
      if (match === true) granted = true
    } else return false
  }
  return granted
}

type RegisteredDocument = {
  id: string
  widgetPages: ReadonlyMap<string, string>
  actionPages: ReadonlyMap<string, string>
}

// Synthetic registrations and resource kind come from the server after admission.
export function allowsPageResource(
  userId: string,
  groups: ReadonlySet<string>,
  rules: readonly Rule[],
  document: RegisteredDocument,
  request: { type: 'widget' | 'action'; id: string; pageId?: string },
) {
  const { type, id } = request
  const registry = type === 'widget' ? document.widgetPages : document.actionPages
  const pageId = registry.get(id)
  if (!pageId || (request.pageId !== undefined && request.pageId !== pageId)) return false
  const documentId = document.id
  return (
    allows(
      userId,
      groups,
      { documentId, resource: { type: 'page', id: pageId }, operation: 'view' },
      rules,
    ) &&
    allows(
      userId,
      groups,
      { documentId, resource: { type, id }, operation: type === 'widget' ? 'view' : 'execute' },
      rules,
    )
  )
}

type DisplayMetadata = { id: string; title: string; icon?: string; description?: string }

type WidgetDefinition = DisplayMetadata & {
  binding?: { entityId: string; fields: readonly DisplayMetadata[] }
}

function displaySummary({ id, title, icon, description }: DisplayMetadata) {
  return { id, title, icon, description }
}

export function projectWidgetMetadata(
  userId: string,
  groups: ReadonlySet<string>,
  rules: readonly Rule[],
  document: RegisteredDocument,
  page: { id: string; widgets: readonly WidgetDefinition[] },
) {
  const visible: (DisplayMetadata & { fields?: DisplayMetadata[] })[] = []
  for (const widget of page.widgets) {
    const request = { type: 'widget', id: widget.id, pageId: page.id } as const
    if (!allowsPageResource(userId, groups, rules, document, request)) continue
    const summary = displaySummary(widget)
    if (widget.binding) {
      const { entityId, fields } = widget.binding
      const readable = projectFieldMetadata(userId, groups, rules, {
        documentId: document.id,
        entityId,
        fields,
      })
      visible.push({ ...summary, fields: readable })
    } else visible.push(summary)
  }
  return visible
}

type Entity = { documentId: string; entityId: string }

function fieldRead(entity: Entity, id: string): Target {
  return {
    documentId: entity.documentId,
    resource: { type: 'field', entityId: entity.entityId, id },
    operation: 'read',
  }
}

export function projectFieldMetadata(
  userId: string,
  groups: ReadonlySet<string>,
  rules: readonly Rule[],
  entity: Entity & { fields: readonly DisplayMetadata[] },
) {
  return entity.fields
    .filter((field) => allows(userId, groups, fieldRead(entity, field.id), rules))
    .map(displaySummary)
}

type PageSummary = { id: string; title: string }
type Page = PageSummary & { listed: boolean; links?: readonly string[] }
type PageGroup = { id: string; title: string; pages: readonly Page[] }

type NavigationAction = DisplayMetadata & { pageId: string; destinationId: string }

export type TestPages = {
  actions?: readonly NavigationAction[]
  widgets?: readonly (WidgetDefinition & { pageId: string })[]
  documentId: string
  entries: readonly (Page | PageGroup)[]
  rules: readonly Rule[]
  defaultId?: string
}

function collectPageIds(entries: TestPages['entries']) {
  const pageIds = new Set<string>()
  for (const entry of entries) {
    for (const { id } of 'pages' in entry ? entry.pages : [entry]) {
      if (!id.trim()) throw new Error('Invalid fixture page ID')
      if (pageIds.has(id)) throw new Error('Duplicate fixture page ID')
      pageIds.add(id)
    }
  }

  return pageIds
}

// Validate the whole set before exposing any grants to the evaluator.
export function decodePageRules(
  db: Home,
  document: Pick<TestPages, 'documentId' | 'entries'>,
  input: unknown,
): Rule[] {
  const parsed = pageViewRules.safeParse(input)
  if (!parsed.success) throw new Error('invalid_page_rules')
  const ids = collectPageIds(document.entries)
  for (const { resource, subject } of parsed.data) {
    if (!ids.has(resource.id)) throw new Error('invalid_page_rules')
    if (subject.type === 'authenticated') continue
    // Validate references only. Active status and memberships are checked at request time.
    const sql =
      subject.type === 'user' ? 'SELECT 1 FROM users WHERE id=?' : 'SELECT 1 FROM groups WHERE id=?'
    if (!db.get(sql, subject.id)) throw new Error('invalid_page_rules')
  }
  return parsed.data.map((rule) => ({ ...rule, documentId: document.documentId }))
}

export function registerTestPages(pages: TestPages) {
  const pageIds = collectPageIds(pages.entries)
  for (const { binding } of pages.widgets ?? []) {
    if (!binding) continue
    if (!binding.entityId.trim()) throw new Error('Invalid fixture entity ID')
    const fieldIds = new Set<string>()
    for (const { id } of binding.fields) {
      if (!id.trim()) throw new Error('Invalid fixture field ID')
      if (fieldIds.has(id)) throw new Error('Duplicate fixture field ID')
      fieldIds.add(id)
    }
  }

  function indexResourcePages(items: readonly { id: string; pageId: string }[] = []) {
    const registry = new Map<string, string>()
    for (const { id, pageId } of items) {
      if (!id.trim()) throw new Error('Invalid fixture resource ID')
      if (registry.has(id)) throw new Error('Duplicate fixture resource ID')
      if (!pageIds.has(pageId)) throw new Error('Unknown fixture source page')
      registry.set(id, pageId)
    }
    return registry
  }

  return {
    ...pages,
    id: pages.documentId,
    widgetPages: indexResourcePages(pages.widgets),
    actionPages: indexResourcePages(pages.actions),
  }
}

// Synthetic pages in sidebar order. Recompute for each admitted request.
export function projectPages(
  userId: string,
  groups: ReadonlySet<string>,
  document: ReturnType<typeof registerTestPages>,
  requestedId?: string,
) {
  const { documentId, rules, entries, defaultId, actions, widgets } = document
  const sidebar: (PageSummary & { pages?: PageSummary[] })[] = []
  const permitted = new Map<string, Page>()
  let selected: PageSummary | undefined

  function visit(page: Page, destination: PageSummary[]) {
    const { id, listed } = page
    const resource = { type: 'page', id } as const
    if (!allows(userId, groups, { documentId, resource, operation: 'view' }, rules)) return
    permitted.set(id, page)
    const summary = { id, title: page.title }
    if (listed) destination.push(summary)
    if (id === requestedId) selected = summary
    // On launch keep the first visible page unless the listed default appears.
    if (requestedId === undefined && listed && (!selected || id === defaultId)) selected = summary
  }

  for (const entry of entries) {
    if ('pages' in entry) {
      const pages: PageSummary[] = []
      for (const page of entry.pages) visit(page, pages)
      if (pages.length) sidebar.push({ id: entry.id, title: entry.title, pages })
    } else visit(entry, sidebar)
  }
  if (!selected) return { sidebar, requested: undefined }
  // Keep the sidebar summary separate from the selected page's metadata.
  const pageId = selected.id
  const requested: PageSummary & {
    links?: PageSummary[]
    actions?: (DisplayMetadata & { destinationId: string })[]
    widgets?: ReturnType<typeof projectWidgetMetadata>
  } = { ...selected }
  const links = permitted.get(pageId)?.links
  if (links) {
    requested.links = links.flatMap((id) => {
      const target = permitted.get(id)
      return target ? [{ id, title: target.title }] : []
    })
  }
  if (actions) {
    requested.actions = actions.flatMap((action) => {
      if (!permitted.has(action.destinationId)) return []
      const request = { type: 'action', id: action.id, pageId } as const
      if (!allowsPageResource(userId, groups, rules, document, request)) return []
      return [{ ...displaySummary(action), destinationId: action.destinationId }]
    })
  }
  if (widgets) {
    requested.widgets = projectWidgetMetadata(userId, groups, rules, document, {
      id: pageId,
      widgets,
    })
  }
  return { sidebar, requested }
}

type Scalar = string | number | boolean
type VisibleCell = { state: 'valid'; value: Scalar } | { state: 'null' | 'invalid' | 'error' }

// Trusted readers are bound to one synthetic row, keyed by stable field ID.
export function projectRow(
  userId: string,
  groups: ReadonlySet<string>,
  rules: readonly Rule[],
  row: Entity & {
    fields: ReadonlyMap<string, () => CellState<Scalar>>
  },
  requested: readonly string[],
) {
  const visible: [string, VisibleCell][] = []
  for (const id of new Set(requested)) {
    const read = row.fields.get(id)
    if (!read) continue
    if (!allows(userId, groups, fieldRead(row, id), rules)) continue
    const cell = read()
    visible.push([
      id,
      cell.state === 'valid' ? { state: 'valid', value: cell.value } : { state: cell.state },
    ])
  }
  return visible.length ? Object.fromEntries(visible) : undefined
}
