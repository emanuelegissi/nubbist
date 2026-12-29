import { reject, type Scalar, same, type Term, term } from './values.ts'

export function unary(op: string, arg: Term) {
  if (!['!', '-', '+'].includes(op)) reject('syntax')
  const type = op === '!' ? 'boolean' : 'number'
  same(type, arg.type)
  return term(type, (run) => {
    const v = arg.get(run)
    if (v === null) return null
    if (op === '!') return !v
    return op === '-' ? -(v as number) : v
  })
}

export function binary(op: string, left: Term, right: Term) {
  const type = same(left.type, right.type)
  if (op === '??') return term(type, (run) => left.get(run) ?? right.get(run))
  if (op === '===' || op === '!==')
    return term('boolean', (run) => {
      const equal = left.get(run) === right.get(run)
      return op === '===' ? equal : !equal
    })
  if (op === '&&' || op === '||') {
    same('boolean', type)
    const decisive = op === '||'
    return term('boolean', (run) => {
      const a = left.get(run)
      if (a === decisive) return decisive
      const b = right.get(run)
      if (b === decisive) return decisive
      return a === null || b === null ? null : !decisive
    })
  }
  const compare = ['<', '<=', '>', '>='].includes(op)
  if (!compare && !['+', '-', '*', '/', '%'].includes(op)) reject('syntax')
  if (type === 'boolean' || (type === 'string' && !compare && op !== '+')) reject('type')
  return term(compare ? 'boolean' : type, (run) => {
    const a = left.get(run),
      b = right.get(run)
    if (a === null || b === null) return null
    switch (op) {
      case '<':
        return a < b
      case '<=':
        return a <= b
      case '>':
        return a > b
      case '>=':
        return a >= b
    }
    if (typeof a === 'string' && typeof b === 'string') return a + b
    if (typeof a !== 'number' || typeof b !== 'number') reject('type')
    switch (op) {
      case '+':
        return a + b
      case '-':
        return a - b
      case '*':
        return a * b
      case '/':
      case '%':
        if (b === 0) reject('calculation')
        return op === '/' ? a / b : a % b
      default:
        return reject('syntax')
    }
  })
}

// Round the canonical decimal spelling, avoiding binary scaling at a half tie.
function round(value: number, scale: number) {
  if (!Number.isInteger(scale) || scale < 0 || scale > 12) reject('calculation')
  const [mantissa, exponent = '0'] = Math.abs(value).toString().split('e')
  const [whole, fraction = ''] = mantissa.split('.')
  const places = fraction.length - Number(exponent) - scale
  if (places <= 0) return value
  const divisor = 10n ** BigInt(places)
  const rounded = (BigInt(whole + fraction) + divisor / 2n) / divisor
  return Math.sign(value) * Number(`${rounded}e-${scale}`)
}

type Numeric = { arity: number; apply: (...args: number[]) => number }
function total(seconds: number, unit: number) {
  if (!Number.isSafeInteger(seconds)) reject('calculation')
  return seconds / unit
}

const numeric: Readonly<Record<string, Numeric>> = {
  DURATION: {
    arity: 3,
    apply: (h, m, s) => {
      if (![h, m, s].every((n) => Number.isSafeInteger(n) && n >= 0) || m >= 60 || s >= 60)
        reject('calculation')
      return h * 3600 + m * 60 + s
    },
  },
  TOTALHOURS: { arity: 1, apply: (s) => total(s, 3600) },
  TOTALMINUTES: { arity: 1, apply: (s) => total(s, 60) },
  ROUND: { arity: 2, apply: round },
}

export function scalarCall(id: string, args: Term[]) {
  if (id === 'ISNULL' || id === 'ISBLANK') {
    if (args.length !== 1) reject('type')
    return term('boolean', (run) => {
      const v = args[0].get(run)
      return v === null || (id === 'ISBLANK' && v === '')
    })
  }
  if (!Object.hasOwn(numeric, id)) reject('binding')
  const fn = numeric[id]
  if (args.length !== fn.arity) reject('type')
  for (const arg of args) same('number', arg.type)
  return term('number', (run) => {
    const values: Scalar[] = args.map((arg) => arg.get(run))
    return values.includes(null) ? null : fn.apply(...(values as number[]))
  })
}

export function method(id: string, receiver: Term) {
  if (id !== 'trim' && id !== 'toUpperCase') reject('binding')
  same('string', receiver.type)
  return term('string', (run) => {
    const text = receiver.get(run) as string | null
    if (text === null) return null
    return id === 'trim' ? text.trim() : text.toUpperCase()
  })
}
