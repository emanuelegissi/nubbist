import type { ObjectExpression } from '@jsep-plugin/object'
import type jsep from 'jsep'
import { binary, scalarCall, textMember, unary } from './operations.ts'
import { decimal, member, type Node, name, parse } from './parse.ts'
import type { prepare as publicPrepare, prepareStyle as publicPrepareStyle } from './public.d.ts'
import {
  type Context,
  checked,
  type Fields,
  failed,
  inputTerm,
  own,
  type Row,
  type Run,
  read,
  reject,
  row,
  type Schema,
  same,
  scalar,
  type Term,
  term,
} from './values.ts'

export {
  type Context,
  ExpressionError,
  failed,
  type Row,
  type Scalar,
  type Schema,
} from './values.ts'

const numericAggregates = {
  SUM: (total: number | null, value: number) => (total ?? 0) + value,
  MIN: (min: number | null, value: number) => Math.min(min ?? value, value),
  MAX: (max: number | null, value: number) => Math.max(max ?? value, value),
}

type Source = { fields: Fields; rows(run: Run): readonly Row[] }

function bounded(value: unknown): readonly Row[] {
  if (value === failed) reject('calculation')
  if (!Array.isArray(value)) reject('invalid')
  if (value.length > 100) reject('limit')
  return value
}

// Bind the complete tree before any context value or provider is read.
// Each term pairs a static type with a fixed interpreter operation.
export const prepare: typeof publicPrepare = (source, schema) => compile(source, schema, 'formula')

export function preparePolicy(source: string, schema: Schema, scope: 'row' | 'page' = 'row') {
  if (scope !== 'row' && scope !== 'page') reject('binding')
  const evaluate = compile(source, schema, scope)
  return (context: Context) => evaluate(context) as boolean | null
}

// Bind the entire condition once. Never cache row-specific permissions or results.
export const prepareStyle: typeof publicPrepareStyle = (source, fields) => {
  const dependencies = new Set<string>()
  const evaluate = compile(source, { variables: { record: fields } }, { dependencies })
  return (canRead, readField) => {
    try {
      for (const key of dependencies) if (canRead(key) !== true) return false
      const record = Object.fromEntries<Row[string]>(
        [...dependencies].map((key) => [key, readField(key)]),
      )
      return evaluate({ values: { record } }) === true
    } catch {
      return false
    }
  }
}

function compile(
  source: string,
  schema: Schema,
  scope: 'formula' | 'row' | 'page' | { dependencies: Set<string> },
) {
  function variable(key: string) {
    if (!['record', 'draft', 'newRecord', 'user', 'value'].includes(key)) reject('binding')
    return own(schema.variables, key)
  }

  function field(node: Node) {
    const { object, key } = member(node)
    const root = name(object)
    const fields = variable(root)
    if (typeof fields === 'string') reject('type')
    const type = own(fields, key)
    if (typeof scope === 'object') {
      if (typeof type !== 'string') reject('binding')
      scope.dependencies.add(key)
    }
    return {
      type,
      get(run: Run) {
        const record = own(run.values, root, 'unavailable')
        if (record === null && node.optional) return null
        return own(row(record), key, 'unavailable')
      },
    }
  }

  function lookup(node: Node, operation: 'lookupOne' | 'lookupRecords' | 'exists'): Source {
    if (node.type !== 'CallExpression' || node.optional) reject('syntax')
    const call = node as jsep.CallExpression
    const { object, key } = member(call.callee)
    if (key !== operation || call.callee.optional || call.arguments.length !== 1) reject('syntax')
    const entity = name(object)
    const fields = own(schema.entities, entity)
    const filter = call.arguments[0] as ObjectExpression
    if (filter.type !== 'ObjectExpression' || !filter.properties.length) reject('syntax')
    const used = new Set<string>()
    const filters = filter.properties.map((prop) => {
      const value = prop.value
      if (prop.type !== 'Property' || prop.computed || prop.shorthand || !value) reject('syntax')
      const key = name(prop.key)
      if (used.has(key)) reject('syntax')
      used.add(key)
      const kind = own(fields, key)
      if (
        value.type !== 'Literal' &&
        value.type !== 'Identifier' &&
        value.type !== 'MemberExpression'
      )
        reject('syntax')
      const operand = bind(value, true)
      same(kind, operand.type)
      return { key, kind, operand, literal: value.type === 'Literal' }
    })
    return {
      fields,
      rows(run) {
        const conditions = filters.map((f) => ({ ...f, value: f.operand.get(run) }))
        if (conditions.some((f) => !f.literal && f.value === null)) return []
        if (!run.provider) reject('unavailable')
        let supplied: readonly Row[]
        try {
          supplied = run.provider(entity)
        } catch {
          reject('unavailable')
        }
        const rows = bounded(supplied)
        const matches: Row[] = []
        for (const item of rows) {
          run.step()
          if (
            conditions.every((f) => {
              run.step()
              return read(row(item), f.key, f.kind) === f.value
            })
          ) {
            matches.push(item)
            if (operation === 'exists') break
          }
        }
        return matches
      },
    }
  }

  function scalarField(node: Node) {
    const { type, get } = field(node)
    if (typeof type !== 'string') reject('type')
    return inputTerm(type, (run) => scalar(get(run), type))
  }

  function access(node: Node, filter: boolean): Term {
    const { object: receiver, key } = member(node)
    const object = receiver as jsep.CoreExpression
    if (object.type === 'Identifier' && typeof variable(name(object)) !== 'string') {
      return scalarField(node)
    }
    if (
      object.type === 'CallExpression' &&
      !filter &&
      object.callee.type === 'MemberExpression' &&
      member(object.callee).key === 'lookupOne'
    ) {
      const query = lookup(object, 'lookupOne')
      const type = own(query.fields, key)
      return inputTerm(type, (run) => {
        const rows = query.rows(run)
        if (rows.length > 1) reject('ambiguous')
        return rows.length ? read(rows[0], key, type) : null
      })
    }
    // A declared relationship field named length takes precedence over text access.
    if (object.type === 'MemberExpression' && object.object.type === 'Identifier') {
      const ref = field(object)
      if (typeof ref.type !== 'string') {
        if (!('one' in ref.type)) reject('type')
        const kind = own(ref.type.one, key)
        return inputTerm(kind, (run) => {
          const related = ref.get(run)
          return related === null ? null : read(row(related), key, kind)
        })
      }
    }
    if (filter) reject('syntax')
    return textMember(key, bind(object))
  }

  function collection(node: Node): Source {
    if (node.type === 'CallExpression') return lookup(node, 'lookupRecords')
    const list = field(node)
    if (typeof list.type === 'string' || !('many' in list.type)) reject('type')
    return { fields: list.type.many, rows: (run) => bounded(list.get(run)) }
  }

  function aggregate(id: string, args: Node[]) {
    if (args.length !== (id === 'COUNT' ? 1 : 2)) reject('type')
    const set = collection(args[0])
    if (id === 'COUNT') return term('number', (run) => set.rows(run).length)
    const combine = own(numericAggregates, id)
    const column = args[1]
    if (column.type !== 'Literal' || typeof column.value !== 'string') reject('syntax')
    const key = column.value
    if (
      Object.hasOwn(Object.prototype, key) ||
      key === 'prototype' ||
      own(set.fields, key) !== 'number'
    )
      reject('type')
    return term('number', (run) => {
      let result: number | null = null
      for (const item of set.rows(run)) {
        run.step()
        const value = read(row(item), key, 'number')
        if (typeof value === 'number') {
          result = combine(result, value)
          checked(result)
        }
      }
      return result
    })
  }

  function bind(node: Node, filter = false): Term {
    const n = node as jsep.CoreExpression
    switch (n.type) {
      case 'Literal': {
        const v = n.value
        if (v === null) return term('null', () => null)
        if (typeof v !== 'number' && typeof v !== 'boolean' && typeof v !== 'string')
          reject('syntax')
        checked(v)
        if (typeof v === 'number' && decimal(n.raw) !== decimal(String(v))) reject('calculation')
        return term(
          typeof v === 'number' ? 'number' : typeof v === 'string' ? 'string' : 'boolean',
          () => v,
        )
      }
      case 'Identifier': {
        const key = name(n)
        const kind = variable(key)
        if (typeof kind !== 'string') reject('type')
        return inputTerm(kind, (run) => read(run.values, key, kind))
      }
      case 'MemberExpression':
        return access(n, filter)
      case 'UnaryExpression':
        return unary(n.operator, bind(n.argument))
      case 'BinaryExpression':
        return binary(n.operator, bind(n.left), bind(n.right))
      case 'ConditionalExpression': {
        const test = bind(n.test),
          yes = bind(n.consequent),
          no = bind(n.alternate)
        same('boolean', test.type)
        return term(same(yes.type, no.type), (run) => {
          const condition = test.get(run)
          return condition === null ? null : (condition ? yes : no).get(run)
        })
      }
      case 'CallExpression': {
        if (n.optional) reject('syntax')
        if (n.callee.type === 'Identifier') {
          const id = name(n.callee)
          if (id === 'COUNT' || Object.hasOwn(numericAggregates, id))
            return aggregate(id, n.arguments)
          return scalarCall(
            id,
            n.arguments.map((arg) => bind(arg)),
          )
        }
        const { object, key } = member(n.callee)
        if (key === 'exists') {
          const query = lookup(n, 'exists')
          return term('boolean', (run) => query.rows(run).length > 0)
        }
        return textMember(
          key,
          bind(object),
          n.arguments.map((arg) => bind(arg)),
          n.callee.optional === true,
        )
      }
      default:
        return reject('syntax')
    }
  }

  // Policies have their own allowlist. Only literals reach the
  // general binder, so adding a formula operation cannot enable it here.
  const inputs: Term[] = []
  function policyField(node: Node) {
    const { object, key } = member(node)
    const root = name(object)
    const allowed = root === 'user' || (scope === 'row' && root === 'record')
    if (node.optional || !allowed) reject('binding')
    return `${root}.${key}`
  }

  function predicate(node: Node, guarded?: string): Term {
    const n = node as jsep.CoreExpression
    switch (n.type) {
      case 'Literal':
        return bind(n)
      case 'MemberExpression': {
        policyField(n)
        const input = scalarField(n)
        inputs.push(input)
        return input
      }
      case 'CallExpression': {
        if (n.optional || n.arguments.length !== 1) reject('binding')
        const fn = name(n.callee)
        if (fn === 'INGROUP') {
          const arg = n.arguments[0]
          if (arg.type !== 'Literal' || typeof arg.value !== 'string') reject('binding')
          const id = arg.value
          if (!id || !schema.approvedGroupIds?.has(id)) reject('binding')
          const membership = term('boolean', (run) => {
            const decision = own(run.memberships, id, 'unavailable')
            if (typeof decision !== 'boolean') reject('invalid')
            return decision
          })
          inputs.push(membership)
          return membership
        }
        if (fn !== 'ISNULL') reject('binding')
        policyField(n.arguments[0])
        return scalarCall(fn, [predicate(n.arguments[0])])
      }
      case 'UnaryExpression':
        if (n.operator !== '!') reject('binding')
        return unary('!', predicate(n.argument, guarded))
      case 'BinaryExpression': {
        const { operator, left, right } = n
        if (operator === '&&' || operator === '||') {
          const first = predicate(left, guarded)
          const guard = left as jsep.CoreExpression
          if (
            operator === '&&' &&
            guard.type === 'BinaryExpression' &&
            guard.operator === '!==' &&
            guard.left.type === 'MemberExpression' &&
            guard.right.type === 'Literal' &&
            guard.right.value === null
          )
            guarded = policyField(guard.left)
          return binary(operator, first, predicate(right, guarded))
        }
        if (!['===', '!==', '<', '<=', '>', '>='].includes(operator)) reject('binding')
        for (const operand of [left, right])
          if (operand.type !== 'Literal' && operand.type !== 'MemberExpression') reject('binding')
        // Without key metadata, conservatively guard all field pairs.
        if (
          left.type === 'MemberExpression' &&
          right.type === 'MemberExpression' &&
          (operator !== '===' || (guarded !== policyField(left) && guarded !== policyField(right)))
        )
          reject('binding')
        return binary(operator, predicate(left), predicate(right))
      }
      default:
        return reject('binding')
    }
  }

  const tree = parse(source)
  const policy = scope === 'row' || scope === 'page'
  const root = policy ? predicate(tree) : bind(tree)
  if (scope !== 'formula' && root.type !== 'boolean') reject('type')
  return ({ values, provider, memberships }: Context) => {
    let budget = 1024
    const run: Run = {
      values,
      provider,
      memberships,
      step() {
        if (--budget < 0) reject('limit')
      },
    }
    // A skipped invalid dependency must never turn a denial into a non-match.
    for (const input of inputs) input.get(run)
    return root.get(run)
  }
}
