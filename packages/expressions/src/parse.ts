import objectPlugin from '@jsep-plugin/object'
import jsep from 'jsep'
import { reject } from './values.ts'

jsep.plugins.register(objectPlugin)
export type Node = jsep.Expression

export function parse(source: string): Node {
  if (typeof source !== 'string') reject('syntax')
  if (source.length > 1024) reject('limit')
  // jsep accepts semicolons, repeated unary signs and whitespace-separated arguments.
  // Ignore quoted contents when checking delimiters that its AST discards.
  const masked = source.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, (token) => {
    if (/[\r\n]/.test(token) || /\\/.test(token.replace(/\\[nrtbfv"'\\]/g, ''))) reject('syntax')
    return '0'
  })
  if (/["';]|\+\+|--|(?:^|[(,{])\s*,|,\s*(?:$|[)}])/.test(masked)) reject('syntax')
  // Some empty groups (for example 1()) disappear completely during parsing.
  if (/\(\s*\)/.test(masked.replace(/(\.\s*[A-Za-z_$][\w$]*)\s*\(\s*\)/g, '$1'))) reject('syntax')
  // The AST also erases parentheses. Require grouping when mixing ?? with && or ||.
  const groups = ['']
  for (const [token] of masked.matchAll(/\?\.|\?\?|&&|\|\||[()[\]{}?:,]/g)) {
    const depth = groups.length - 1
    if ('([{'.includes(token)) {
      if (depth >= 24) reject('limit')
      groups.push('')
    } else if (')]}'.includes(token)) {
      if (!depth) reject('syntax')
      groups.pop()
    } else if ('?:,'.includes(token)) groups[depth] = ''
    else if (token !== '?.') {
      const kind = token === '??' ? 'nullish' : 'logical'
      if (groups[depth] && groups[depth] !== kind) reject('syntax')
      groups[depth] = kind
    }
  }
  let root: Node
  try {
    root = jsep(source)
  } catch {
    reject('syntax')
  }
  let nodes = 0
  let commas = masked.split(',').length - 1
  function visit(value: unknown, depth: number) {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth)
      return
    }
    if (++nodes > 128 || depth > 24) reject('limit')
    for (const [key, child] of Object.entries(value)) {
      if ((key === 'arguments' || key === 'properties') && Array.isArray(child))
        commas -= Math.max(0, child.length - 1)
      visit(child, depth + 1)
    }
  }
  visit(root, 1)
  if (commas !== 0) reject('syntax')
  return root
}

export function name(node: Node): string {
  if (node.type !== 'Identifier' || typeof node.name !== 'string') reject('syntax')
  if (
    !/^[A-Za-z_$][\w$]*$/.test(node.name) ||
    Object.hasOwn(Object.prototype, node.name) ||
    node.name === 'prototype'
  )
    reject('binding')
  return node.name
}
export function member(node: Node) {
  if (node.type !== 'MemberExpression' || node.computed) reject('syntax')
  const { object, property } = node as jsep.MemberExpression
  return { object, key: name(property) }
}

// Compare significant digits and decimal position before accepting a rounded literal.
export function decimal(raw: string) {
  const [mantissa, power = '0'] = raw.toLowerCase().split('e')
  const [whole, fraction = ''] = mantissa.split('.')
  const digits = (whole + fraction).replace(/^0+/, '')
  if (!digits) return '0'
  const significant = digits.replace(/0+$/, '')
  return `${significant}e${Number(power) - fraction.length + digits.length - significant.length}`
}
