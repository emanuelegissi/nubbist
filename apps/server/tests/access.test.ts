import { decodeCell, text } from '@nubbist/contracts/codecs'
import { preparePolicy, prepareStyle } from '@nubbist/expressions'
import { expect, onTestFinished, test, vi } from 'vitest'
import {
  allows,
  allowsPageResource,
  decodePageRules,
  projectFieldMetadata,
  projectPages,
  projectRow,
  projectWidgetMetadata,
  registerTestPages,
  type TestPages,
} from '../src/access.js'
import { openHome } from '../src/home.js'

const managers = { type: 'group', id: 'managers' } as const
const employees = { type: 'group', id: 'employees' } as const
const groups = new Set([managers.id, employees.id])
const courses = {
  documentId: 'training',
  resource: { type: 'entity', id: 'courses' },
  operation: 'read',
} as const
const grant = { ...courses, subject: managers, effect: 'allow' } as const
const deny = { ...courses, subject: employees, effect: 'deny' } as const
const direct = { ...courses, subject: { type: 'user', id: 'alice' }, effect: 'allow' } as const

test('only an applicable grant gives access, including for owners', () => {
  expect(allows('alice', groups, courses, [])).toBe(false)
  expect(allows('alice', groups, courses, [grant])).toBe(true)
  expect(allows('alice', new Set(), courses, [direct])).toBe(true)
  expect(allows('bob', new Set(['owner']), courses, [direct, grant])).toBe(false)
  const everyone = { ...grant, subject: { type: 'authenticated' } } as const
  expect(allows('', groups, courses, [everyone])).toBe(false)
  expect(allows('bob', new Set(), courses, [everyone])).toBe(true)
})

test('group denial wins in either order and changing membership takes effect immediately', () => {
  const current = new Set(['managers'])
  const rules = [grant, direct, deny]
  expect(allows('alice', current, courses, rules)).toBe(true)
  current.add('employees')
  expect(allows('alice', current, courses, rules)).toBe(false)
  expect(allows('alice', current, courses, rules.toReversed())).toBe(false)
  current.delete('managers')
  expect(allows('alice', current, courses, [grant])).toBe(false)
})

test('unrelated subjects cannot trigger predicate evaluation', () => {
  const condition = vi.fn(() => null)
  expect(
    allows('bob', new Set(['managers']), courses, [
      grant,
      { ...deny, condition },
      { ...deny, subject: direct.subject, condition },
    ]),
  ).toBe(true)
  expect(condition).not.toHaveBeenCalled()
})

test.each([
  [5, true, false],
  [1, false, true],
  [null, false, false],
  ['N/A', false, false],
] as const)('combines policy results for department %s', (department, allowed, unblocked) => {
  const predicate = preparePolicy('record.department > 2', {
    variables: { record: { department: 'number' } },
  })
  const condition = () => predicate({ values: { record: { department } } })
  expect(allows('alice', groups, courses, [{ ...grant, condition }])).toBe(allowed)
  expect(allows('alice', groups, courses, [direct, { ...deny, condition }])).toBe(unblocked)
  expect(allows('alice', groups, courses, [direct, { ...grant, condition }])).toBe(
    department !== 'N/A',
  )
})

test('missing membership decisions fail closed even after a grant', () => {
  const predicate = preparePolicy('!INGROUP("reviewers")', {
    variables: {},
    approvedGroupIds: new Set(['reviewers']),
  })
  const condition = () => predicate({ values: {} })
  for (const rule of [grant, deny]) {
    expect(allows('alice', groups, courses, [direct, { ...rule, condition }])).toBe(false)
  }
})

test.each([
  { ...courses, documentId: 'archive' },
  { ...courses, resource: { type: 'field', entityId: 'courses', id: 'courses' } },
  { ...courses, resource: { type: 'entity', id: 'Courses' } },
  { ...courses, operation: 'update' },
] as const)('isolates rules before evaluating conditions for %j', (other) => {
  const condition = vi.fn(() => true)
  expect(allows('alice', groups, other, [{ ...grant, condition }])).toBe(false)
  expect(allows('alice', groups, courses, [grant, { ...deny, ...other, condition }])).toBe(true)
  expect(condition).not.toHaveBeenCalled()
})

const pages = [
  { id: 'courses', title: 'Courses', listed: true },
  { id: 'details', title: 'Course details', listed: false },
  { id: 'payroll', title: 'Private payroll', listed: true },
  { id: 'notes', title: 'Private notes', listed: false },
  { id: 'staff', title: 'Employees', listed: true },
]
const pageRules = ['courses', 'details', 'staff'].map(
  (id) =>
    ({
      ...grant,
      resource: { type: 'page', id },
      operation: 'view',
    }) as const,
)

function trainingPages(overrides: Partial<TestPages> = {}) {
  return registerTestPages({
    documentId: 'training',
    entries: pages,
    rules: pageRules,
    ...overrides,
  })
}

const pageDocument = {
  documentId: 'training',
  entries: [{ id: 'group', title: 'Training', pages }],
}
const pageView = { resource: { type: 'page', id: 'details' }, operation: 'view' } as const
const pageAllow = { ...pageView, subject: managers, effect: 'allow' }

function ruleHome() {
  const db = openHome(':memory:')
  onTestFinished(() => db.close())
  db.exec(`INSERT INTO users (id, username) VALUES ('alice', 'Alice Smith');
    INSERT INTO groups VALUES ('managers', 'Managers'), ('employees', 'Employees')`)
  return db
}

test('unknown and wrong-kind subjects invalidate the entire proposal, including denials', () => {
  const db = ruleHome()
  for (const subject of [
    { type: 'user', id: 'missing' },
    { type: 'group', id: 'missing' },
    { type: 'user', id: 'managers' },
    { type: 'group', id: 'alice' },
    { type: 'user', id: 'Alice Smith' },
    { type: 'group', id: 'Managers' },
  ]) {
    const denial = { ...pageAllow, effect: 'deny', subject }
    expect(() => decodePageRules(db, pageDocument, [pageAllow, denial])).toThrow(
      'invalid_page_rules',
    )
  }
})

test('subject validation follows stable IDs and rechecks the home on each proposal', () => {
  const db = ruleHome()
  const direct = { ...pageAllow, subject: { type: 'user', id: 'alice' } }
  db.exec(`UPDATE users SET active=0, username='Renamed' WHERE id='alice';
    UPDATE groups SET name='Renamed' WHERE id='managers'`)
  expect(decodePageRules(db, pageDocument, [direct, pageAllow])).toHaveLength(2)
  db.exec("DELETE FROM groups WHERE id='managers'")
  expect(() => decodePageRules(db, pageDocument, [direct, pageAllow])).toThrow('invalid_page_rules')
})

test('decoded page rules use the server document and ordinary evaluator precedence', () => {
  const db = ruleHome()
  const target = { ...pageView, documentId: pageDocument.documentId }
  const check = (input: unknown) =>
    allows('alice', groups, target, decodePageRules(db, pageDocument, input))
  const direct = { ...pageAllow, subject: { type: 'user', id: 'alice' } }
  const all = { ...pageAllow, subject: { type: 'authenticated' } }
  const block = { ...pageAllow, subject: employees, effect: 'deny' }
  expect(check([])).toBe(false)
  expect(check([direct])).toBe(true)
  expect(check([all])).toBe(true)
  expect(check([pageAllow])).toBe(true)
  expect(check([direct, block])).toBe(false)
  expect(check([block, all])).toBe(false)
  expect(
    allows(
      'alice',
      groups,
      { ...target, documentId: 'other' },
      decodePageRules(db, pageDocument, [all]),
    ),
  ).toBe(false)
})

test('one malformed denial invalidates the entire page rule set', () => {
  const db = ruleHome()
  const block = { ...pageAllow, effect: 'deny' }
  for (const invalid of [
    { operation: 'edit' },
    { effect: 'ignore' },
    { documentId: 'other' },
    { predicate: 'true' },
    { condition: null },
    { approvedFieldIds: [] },
    { subject: { type: 'owner' } },
    { subject: { type: 'user' } },
    { subject: { type: 'group', id: '  ' } },
    { subject: { type: 'authenticated', id: 'alice' } },
    { resource: { type: 'widget', id: 'details' } },
    { resource: { type: 'page', id: 'group' } },
    { resource: { ...pageView.resource, extra: true } },
  ]) {
    expect(() => decodePageRules(db, pageDocument, [pageAllow, { ...block, ...invalid }])).toThrow(
      'invalid_page_rules',
    )
  }
  for (const input of [null, pageAllow, [null], [pageAllow, {}]]) {
    expect(() => decodePageRules(db, pageDocument, input)).toThrow('invalid_page_rules')
  }
})

test('page IDs must be unique across standalone and grouped pages regardless of listing', () => {
  const page = pages[0]
  const group = { id: 'group', title: 'Group', pages: [{ ...page, listed: false }] }
  for (const entries of [
    [page, page],
    [page, group],
    [group, { ...group, id: 'other' }],
  ]) {
    expect(() => trainingPages({ entries })).toThrow('Duplicate fixture page ID')
  }
})

test('blank page and resource IDs are rejected at registration', () => {
  const widget = { id: ' ', pageId: 'courses', title: 'Grid' }
  expect(() => trainingPages({ entries: [{ ...pages[0], id: '' }] })).toThrow(
    'Invalid fixture page ID',
  )
  expect(() => trainingPages({ widgets: [widget] })).toThrow('Invalid fixture resource ID')
  expect(() => trainingPages({ actions: [{ ...widget, destinationId: 'details' }] })).toThrow(
    'Invalid fixture resource ID',
  )
})

test('only registered pages can host widgets and actions, including unlisted pages', () => {
  const entries = [{ id: 'group', title: 'Group', pages }]
  const widget = { id: 'open', pageId: 'details', title: 'Open' }
  const action = { ...widget, destinationId: 'missing' }
  for (const pageId of ['group', 'unknown', '']) {
    expect(() => trainingPages({ entries, widgets: [{ ...widget, pageId }] })).toThrow(
      'Unknown fixture source page',
    )
    expect(() => trainingPages({ entries, actions: [{ ...action, pageId }] })).toThrow(
      'Unknown fixture source page',
    )
  }
  expect(() => trainingPages({ entries, widgets: [widget], actions: [action] })).not.toThrow()
})

test.each([
  [' ', ['title'], 'Invalid fixture entity ID'],
  ['courses', ['title', '  '], 'Invalid fixture field ID'],
  ['courses', ['title', 'notes', 'title'], 'Duplicate fixture field ID'],
] as const)('rejects invalid widget bindings: %s %j', (entityId, ids, error) => {
  const fields = ids.map((id) => ({ id, title: 'Field' }))
  const widget = { id: 'grid', title: 'Grid', pageId: 'courses', binding: { entityId, fields } }
  expect(() => trainingPages({ widgets: [widget] })).toThrow(error)
})

test('field IDs can repeat across widgets while read grants remain entity-specific', () => {
  const fields = [{ id: 'title', title: 'Title' }]
  const widgets = ['grid', 'card', 'staff'].map((id) => ({
    id,
    title: id,
    pageId: 'courses',
    binding: { entityId: id === 'staff' ? 'staff' : 'courses', fields },
  }))
  const rules = [
    ...pageRules,
    ...widgets.map(({ id }) => ({ ...pageRules[0], resource: { type: 'widget', id } as const })),
    { ...grant, approvedFieldIds: ['title'] },
  ]
  const result = projectPages('alice', groups, trainingPages({ widgets, rules }))
  expect(result.requested?.widgets).toEqual([
    { id: 'grid', title: 'grid', fields },
    { id: 'card', title: 'card', fields },
    { id: 'staff', title: 'staff', fields: [] },
  ])
})

test('ambiguous action registrations are rejected', () => {
  const action = { id: 'open', title: 'Open', pageId: 'courses', destinationId: 'details' }
  expect(() => trainingPages({ actions: [action, { ...action, pageId: 'staff' }] })).toThrow(
    'Duplicate fixture resource ID',
  )
})

test('sidebar preserves permitted listed pages in order and direct access includes unlisted pages', () => {
  const sidebar = [
    { id: 'courses', title: 'Courses' },
    { id: 'staff', title: 'Employees' },
  ]
  const open = (id: string) =>
    projectPages('alice', groups, trainingPages({ defaultId: 'staff' }), id)
  expect(open('courses')).toEqual({ sidebar, requested: sidebar[0] })
  expect(open('details')).toEqual({
    sidebar,
    requested: { id: 'details', title: 'Course details' },
  })
  for (const id of ['payroll', 'notes', 'unknown']) {
    expect(open(id)).toStrictEqual({ sidebar, requested: undefined })
  }
})

test('launch prefers the listed default and otherwise follows permitted sidebar order', () => {
  const launch = (defaultId?: string) =>
    projectPages('alice', groups, trainingPages({ defaultId })).requested
  expect(launch('staff')).toEqual({ id: 'staff', title: 'Employees' })
  for (const id of ['payroll', 'details', 'unknown', undefined]) {
    expect(launch(id)).toEqual({ id: 'courses', title: 'Courses' })
  }
})

test('launch skips a denied first page', () => {
  const rules = pageRules.filter((rule) => rule.resource.id !== 'courses')
  const result = projectPages('alice', groups, trainingPages({ rules, defaultId: 'courses' }))
  expect(result.requested).toEqual({ id: 'staff', title: 'Employees' })
})

test('an empty sidebar permits an authorized deep link but has no launch page', () => {
  const rules = pageRules.filter((rule) => rule.resource.id === 'details')
  const open = (id?: string) =>
    projectPages('alice', groups, trainingPages({ rules, defaultId: 'details' }), id)
  expect(open()).toStrictEqual({ sidebar: [], requested: undefined })
  expect(open('details')).toEqual({
    sidebar: [],
    requested: { id: 'details', title: 'Course details' },
  })
})

test('sidebar drops empty groups and keeps authorized children in configured order', () => {
  const [courses, details, payroll, notes, staff] = pages
  const entries = [
    { id: 'empty', title: 'Unused', pages: [] },
    { id: 'private', title: 'Confidential', pages: [payroll] },
    { id: 'training', title: 'Training', pages: [staff, notes, details, courses] },
  ]
  const open = (defaultId?: string) =>
    projectPages('alice', groups, trainingPages({ entries, defaultId }))
  const children = [
    { id: 'staff', title: 'Employees' },
    { id: 'courses', title: 'Courses' },
  ]
  expect(open('payroll')).toStrictEqual({
    sidebar: [{ id: 'training', title: 'Training', pages: children }],
    requested: children[0],
  })
  expect(open('courses').requested).toEqual(children[1])
})

test('an unlisted bookmark opens without exposing its group or changing sidebar order', () => {
  const [courses, details, payroll, notes, staff] = pages
  const entries = [
    courses,
    { id: 'links', title: 'Internal links', pages: [details, payroll] },
    { id: 'people', title: 'People', pages: [notes, staff] },
  ]
  expect(projectPages('alice', groups, trainingPages({ entries }), 'details')).toStrictEqual({
    sidebar: [
      { id: 'courses', title: 'Courses' },
      { id: 'people', title: 'People', pages: [{ id: 'staff', title: 'Employees' }] },
    ],
    requested: { id: 'details', title: 'Course details' },
  })
})

test('navigation resolves only authorized page IDs and keeps unlisted links in authored order', () => {
  const [courses, details, payroll, notes, staff] = pages
  const entries = [
    { ...courses, links: ['staff', 'payroll', 'missing', 'notes', 'details'] },
    {
      id: 'group',
      title: 'Training',
      pages: [{ ...details, links: ['courses'] }, payroll, notes, staff],
    },
  ]
  const rules = [
    ...pageRules,
    { ...pageRules[0], resource: { type: 'page', id: 'missing' } as const },
  ]
  const result = projectPages('alice', groups, trainingPages({ rules, entries }))
  expect(result.requested).toStrictEqual({
    id: 'courses',
    title: 'Courses',
    links: [
      { id: 'staff', title: 'Employees' },
      { id: 'details', title: 'Course details' },
    ],
  })
  expect(result.sidebar[0]).toStrictEqual({ id: 'courses', title: 'Courses' })
})

test('membership loss removes a destination link while the source stays authorized', () => {
  const [courses, details] = pages
  const entries = [{ ...courses, links: ['details'] }, details]
  const current = new Set([managers.id, employees.id])
  const rules = [{ ...pageRules[0], subject: employees }, pageRules[1]]
  const open = (id: string) => projectPages('alice', current, trainingPages({ rules, entries }), id)
  expect(open('courses').requested?.links).toEqual([{ id: 'details', title: 'Course details' }])
  current.delete(managers.id)
  expect(open('courses').requested?.links).toEqual([])
  expect(open('details').requested).toBeUndefined()
})

test('losing page grants removes sidebar entries and blocks an unlisted bookmark', () => {
  const current = new Set([managers.id])
  const open = () => projectPages('alice', current, trainingPages(), 'details')
  expect(open().requested?.id).toBe('details')
  current.clear()
  expect(open()).toStrictEqual({ sidebar: [], requested: undefined })
})

const training = {
  id: 'training',
  widgetPages: new Map([['roster', 'details']]),
  actionPages: new Map([['roster', 'details']]),
}
const widgetGrant = {
  ...grant,
  subject: employees,
  resource: { type: 'widget', id: 'roster' },
  operation: 'view',
} as const
const actionGrant = {
  ...grant,
  subject: employees,
  resource: { type: 'action', id: 'roster' },
  operation: 'execute',
} as const

test.each([widgetGrant, actionGrant])(
  '$resource.type requires its own grant and page access in the admitted document',
  (permission) => {
    const rules = [...pageRules, permission]
    const request = permission.resource
    expect(
      allowsPageResource('alice', groups, rules, training, { ...request, pageId: 'details' }),
    ).toBe(true)
    expect(allowsPageResource('alice', groups, pageRules, training, request)).toBe(false)
    expect(allowsPageResource('alice', groups, [permission], training, request)).toBe(false)
    expect(allowsPageResource('alice', groups, rules, { ...training, id: 'other' }, request)).toBe(
      false,
    )
  },
)

test.each([widgetGrant, actionGrant])(
  '$resource.type rejects page substitution and missing registration',
  (permission) => {
    const rules = [...pageRules, permission]
    const request = permission.resource
    const unregistered =
      request.type === 'widget'
        ? { ...training, widgetPages: new Map<string, string>() }
        : { ...training, actionPages: new Map<string, string>() }
    expect(
      allowsPageResource('alice', groups, rules, training, { ...request, pageId: 'courses' }),
    ).toBe(false)
    expect(allowsPageResource('alice', groups, rules, unregistered, request)).toBe(false)
  },
)

test.each([widgetGrant, actionGrant])(
  'direct $resource.type access rechecks the registered page after membership loss',
  (permission) => {
    const current = new Set([managers.id, employees.id])
    const rules = [...pageRules, permission, { ...pageRules[0], subject: employees }]
    const check = (pageId?: string) =>
      allowsPageResource('alice', current, rules, training, { ...permission.resource, pageId })
    expect(check()).toBe(true)
    current.delete(managers.id)
    expect(check()).toBe(false)
    expect(check('courses')).toBe(false)
  },
)

test('widget and action view grants cannot authorize execution of the same ID', () => {
  const rules = [...pageRules, widgetGrant, { ...actionGrant, operation: 'view' }]
  expect(allowsPageResource('alice', groups, rules, training, actionGrant.resource)).toBe(false)
})

const rosterMetadata = {
  id: 'roster',
  title: 'Roster',
  icon: 'people',
  description: 'Participants',
}

test('widget metadata excludes denied widgets and internal configuration', () => {
  const document = {
    ...training,
    widgetPages: new Map([
      ['notes', 'details'],
      ['roster', 'details'],
    ]),
  }
  const denied = {
    id: 'notes',
    get title(): string {
      throw new Error('denied metadata read')
    },
    icon: 'private',
    description: 'Private notes',
  }
  const page = { id: 'details', widgets: [denied, { ...rosterMetadata, config: 'internal' }] }
  const rules = [...pageRules, widgetGrant]
  expect(projectWidgetMetadata('alice', groups, rules, document, page)).toStrictEqual([
    rosterMetadata,
  ])
  expect(
    projectWidgetMetadata('alice', groups, rules, document, { ...page, id: 'courses' }),
  ).toEqual([])
})

test.each([employees, managers])(
  'widget metadata disappears after losing $id membership',
  ({ id }) => {
    const current = new Set([managers.id, employees.id])
    const page = { id: 'details', widgets: [rosterMetadata] }
    const read = () =>
      projectWidgetMetadata('alice', current, [...pageRules, widgetGrant], training, page)
    expect(read()).toStrictEqual([rosterMetadata])
    current.delete(id)
    expect(read()).toEqual([])
  },
)

test('page view grants no access to a widget with the same ID', () => {
  const page = { ...courses, resource: { type: 'page', id: 'courses' }, operation: 'view' } as const
  const rules = [{ ...grant, ...page }]
  expect(allows('alice', groups, page, rules)).toBe(true)
  expect(
    allows('alice', groups, { ...page, resource: { type: 'widget', id: 'courses' } }, rules),
  ).toBe(false)
  expect(allows('alice', groups, courses, rules)).toBe(false)
})

test('missing target identifiers cannot match equally incomplete rules', () => {
  for (const target of [
    { ...courses, documentId: '' },
    { ...courses, resource: { ...courses.resource, id: '' } },
    { ...courses, operation: '' },
  ])
    expect(allows('alice', groups, target, [{ ...grant, ...target }])).toBe(false)
})

test('page view conditions need only identity and current membership before any row loads', () => {
  const page = { ...courses, resource: { type: 'page', id: 'courses' }, operation: 'view' } as const
  const check = preparePolicy(
    'user.id === "alice" && INGROUP("managers")',
    {
      variables: { user: { id: 'string' } },
      approvedGroupIds: new Set(['managers']),
    },
    'page',
  )
  function view(id: string, current: Set<string>) {
    const condition = () =>
      check({ values: { user: { id } }, memberships: { managers: current.has('managers') } })
    return allows(id, current, page, [
      { ...page, subject: { type: 'authenticated' }, effect: 'allow', condition },
    ])
  }
  expect(view('alice', groups)).toBe(true)
  expect(view('bob', groups)).toBe(false)
  expect(view('alice', new Set())).toBe(false)
})

function courseField(id: string) {
  return { ...courses, resource: { type: 'field', entityId: courses.resource.id, id } } as const
}
const title = courseField('title-id')
const titleGrant = { ...grant, approvedFieldIds: [title.resource.id] }

test('an entity grant alone exposes no fields', () => {
  expect(allows('alice', groups, title, [grant])).toBe(false)
  expect(
    allows('alice', groups, title, [{ ...grant, approvedFieldIds: JSON.parse('"title-id"') }]),
  ).toBe(false)
  expect(allows('alice', groups, title, [titleGrant])).toBe(true)
  expect(allows('alice', groups, courseField('notes-id'), [titleGrant])).toBe(false)
  expect(allows('alice', groups, courseField(''), [grant])).toBe(false)
})

test('field approvals stay with the matching subject, operation and row condition', () => {
  const update = { ...title, operation: 'update' }
  const conditional = { ...titleGrant, condition: () => false }
  const rules = [titleGrant, direct, { ...direct, operation: 'update' }]
  expect(allows('alice', new Set(), title, rules)).toBe(false)
  expect(allows('alice', groups, update, rules)).toBe(false)
  expect(allows('alice', groups, title, [conditional, direct])).toBe(false)
  expect(allows('alice', groups, title, [titleGrant, deny])).toBe(false)
})

test('an unrelated field grant cannot trigger a failing condition', () => {
  const condition = vi.fn(() => null)
  const notes = { ...grant, approvedFieldIds: ['notes-id'], condition }
  expect(allows('alice', groups, title, [notes, titleGrant])).toBe(true)
  expect(condition).not.toHaveBeenCalled()
})

const fieldGrant = { ...direct, ...title }
const fieldDeny = { ...deny, ...title }

test('a field-only grant exposes neither its entity nor any sibling or hidden key', () => {
  const rules = [fieldGrant]
  expect(allows('alice', groups, title, rules)).toBe(true)
  expect(allows('bob', groups, title, rules)).toBe(false)
  expect(allows('alice', groups, courses, rules)).toBe(false)
  for (const id of ['notes-id', 'primary-key'])
    expect(allows('alice', groups, courseField(id), rules)).toBe(false)
})

test('entity and field denials override grants in either order', () => {
  for (const rules of [
    [fieldGrant, deny],
    [titleGrant, fieldDeny],
    [fieldGrant, fieldDeny],
  ]) {
    expect(allows('alice', groups, title, rules)).toBe(false)
    expect(allows('alice', groups, title, rules.toReversed())).toBe(false)
  }
  expect(allows('alice', groups, courses, [grant, fieldDeny])).toBe(true)
})

test('field conditions apply independently on each row and fail closed', () => {
  let matches: boolean | null = false
  const condition = () => matches
  const grants = [{ ...fieldGrant, condition }]
  const restricted = [titleGrant, { ...fieldDeny, condition }]
  expect(allows('alice', groups, title, grants)).toBe(false)
  expect(allows('alice', groups, title, restricted)).toBe(true)
  matches = true
  expect(allows('alice', groups, title, grants)).toBe(true)
  expect(allows('alice', groups, title, restricted)).toBe(false)
  matches = null
  expect(allows('alice', groups, title, grants)).toBe(false)
  expect(allows('alice', groups, title, restricted)).toBe(false)
})

test('unrelated field rules cannot grant, deny or run conditions', () => {
  const condition = vi.fn(() => true)
  for (const other of [
    courseField('notes-id'),
    { ...title, resource: { ...title.resource, entityId: 'employees' } },
    { ...title, operation: 'update' },
    { ...title, documentId: 'archive' },
  ]) {
    expect(allows('alice', groups, other, [{ ...fieldGrant, condition }])).toBe(false)
    expect(
      allows('alice', groups, title, [titleGrant, { ...fieldDeny, ...other, condition }]),
    ).toBe(true)
  }
  expect(condition).not.toHaveBeenCalled()
})

const course = { documentId: courses.documentId, entityId: courses.resource.id }

const titleMetadata = { id: 'title-id', title: 'Title', icon: 'text', description: 'Course name' }
const courseMetadata = {
  ...course,
  fields: [
    { ...titleMetadata, column: 'internal_title' },
    {
      id: 'notes-id',
      get title(): string {
        throw new Error('restricted metadata read')
      },
    },
  ],
}

test('shared metadata omits unapproved fields and respects explicit field denials', () => {
  const read = (rules: Parameters<typeof projectFieldMetadata>[2]) =>
    projectFieldMetadata('alice', groups, rules, courseMetadata)
  expect(read([titleGrant])).toStrictEqual([titleMetadata])
  const both = { ...grant, approvedFieldIds: ['title-id', 'notes-id'] }
  expect(read([both, { ...deny, ...courseField('notes-id') }])).toStrictEqual([titleMetadata])
  expect(read([titleGrant, fieldDeny])).toEqual([])
})

test('direct field metadata grants stay scoped to read, entity and document', () => {
  const read = (entity: Parameters<typeof projectFieldMetadata>[3]) =>
    projectFieldMetadata('alice', groups, [fieldGrant], entity)
  expect(read(courseMetadata)).toStrictEqual([titleMetadata])
  expect(read({ ...courseMetadata, entityId: 'other' })).toEqual([])
  expect(read({ ...courseMetadata, documentId: 'other' })).toEqual([])
  expect(
    projectFieldMetadata('alice', groups, [{ ...titleGrant, operation: 'update' }], courseMetadata),
  ).toEqual([])
})

test('shared metadata drops a field when its granting membership ends', () => {
  const current = new Set([managers.id])
  const read = () => projectFieldMetadata('alice', current, [titleGrant], courseMetadata)
  expect(read()).toStrictEqual([titleMetadata])
  current.clear()
  expect(read()).toEqual([])
})

test('a field-only projection never reads the hidden key or unrequested siblings', () => {
  const hidden = vi.fn(() => decodeCell(text, 'private'))
  const read = vi.fn(() => decodeCell(text, 'Safety'))
  const fields = new Map([
    ['primary-key', hidden],
    ['title-id', read],
    ['notes-id', hidden],
  ])
  const notesGrant = { ...direct, ...courseField('notes-id') }
  const result = projectRow('alice', groups, [fieldGrant, notesGrant], { ...course, fields }, [
    'primary-key',
    'title-id',
    'title-id',
    'unknown',
  ])
  expect(result).toEqual({ 'title-id': { state: 'valid', value: 'Safety' } })
  expect(read).toHaveBeenCalledOnce()
  expect(hidden).not.toHaveBeenCalled()
})

test('row conditions omit denied fields while preserving a readable NULL', () => {
  const read = vi.fn(() => decodeCell(text, 'Safety'))
  const fields = new Map([
    ['title-id', read],
    ['notes-id', () => decodeCell(text, null)],
  ])
  const both = { ...grant, approvedFieldIds: ['title-id', 'notes-id'] }
  const rules = [both, { ...fieldDeny, condition: () => true }]
  expect(projectRow('alice', groups, rules, { ...course, fields }, both.approvedFieldIds)).toEqual({
    'notes-id': { state: 'null' },
  })
  expect(read).not.toHaveBeenCalled()
})

test('no row escapes when no requested field can be read', () => {
  const read = vi.fn(() => decodeCell(text, 'Safety'))
  const row = { ...course, fields: new Map([['title-id', read]]) }
  const update = { ...fieldGrant, operation: 'update' }
  expect(projectRow('alice', groups, [update], row, ['title-id'])).toBeUndefined()
  expect(projectRow('alice', groups, [fieldGrant, deny], row, ['title-id'])).toBeUndefined()
  expect(projectRow('alice', groups, [fieldGrant], row, [])).toBeUndefined()
  expect(
    projectRow('alice', groups, [fieldGrant], { ...row, documentId: 'other' }, ['title-id']),
  ).toBeUndefined()
  expect(read).not.toHaveBeenCalled()
})

test('projected cell states omit conversion diagnostics', () => {
  for (const [stored, state] of [
    [42n, 'invalid'],
    [undefined, 'error'],
  ] as const) {
    const fields = new Map([['title-id', () => decodeCell(text, stored)]])
    expect(projectRow('alice', groups, [titleGrant], { ...course, fields }, ['title-id'])).toEqual({
      'title-id': { state },
    })
  }
})

test('style dependencies require current read access even when the branch would be skipped', () => {
  const match = prepareStyle('record.title === "Safety" || record.notes === "private"', {
    title: 'string',
    notes: 'string',
  })
  const both = { ...grant, approvedFieldIds: ['title-id', 'notes-id'] }
  const notesDeny = { ...deny, ...courseField('notes-id') }
  const current = new Set(['managers'])
  const canRead = (name: string) =>
    allows('alice', current, courseField(`${name}-id`), [both, notesDeny])
  const read = vi.fn((name: string) => (name === 'title' ? 'Safety' : 'private'))
  expect(match(canRead, read)).toBe(true)
  read.mockClear()
  current.add('employees')
  expect(match(canRead, read)).toBe(false)
  expect(read).not.toHaveBeenCalled()
})
