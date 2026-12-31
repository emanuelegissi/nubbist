import { own, reject, type Scalar, same, type Term, term, valueState } from './values.ts'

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

function total(seconds: number, unit: number) {
  if (!Number.isSafeInteger(seconds)) reject('calculation')
  return seconds / unit
}

// Interpreter only. Each scalar call costs one term step in addition to
// its arguments. Evaluate all arguments so NULL cannot mask a failed read.
type ScalarFunction = { description: string; example: string } & (
  | { signature: 'numeric'; arity: number; apply: (...args: number[]) => number }
  | { signature: 'state'; state: 'valid' | 'invalid' | 'error' }
  | { signature: 'predicate'; apply: (value: Scalar) => boolean }
  | { signature: 'matching'; apply: (left: Scalar, right: Scalar) => Scalar }
)

const functions: Readonly<Record<string, ScalarFunction>> = {
  ISVALID: {
    signature: 'state',
    state: 'valid',
    description: 'Test for a valid non-NULL value.',
    example: 'ISVALID(record.durationSeconds)',
  },
  ISINVALID: {
    signature: 'state',
    state: 'invalid',
    description: 'Test for an incompatible input.',
    example: 'ISINVALID(record.durationSeconds)',
  },
  ISERROR: {
    signature: 'state',
    state: 'error',
    description: 'Test for a failed calculation.',
    example: 'ISERROR(record.durationSeconds / 60)',
  },
  ISNULL: {
    signature: 'predicate',
    description: 'Test for NULL.',
    example: 'ISNULL(record.notes)',
    apply: (value) => value === null,
  },
  ISBLANK: {
    signature: 'predicate',
    description: 'Test for NULL or empty text.',
    example: 'ISBLANK(record.notes)',
    apply: (value) => value === null || value === '',
  },
  NULLIF: {
    signature: 'matching',
    description: 'Return NULL for equal values, otherwise the first value.',
    example: 'NULLIF(record.notes, "")',
    apply: (left, right) => (left === right ? null : left),
  },
  DURATION: {
    signature: 'numeric',
    description: 'Convert whole hours, minutes and seconds to elapsed seconds.',
    example: 'DURATION(8, 0, 0)',
    arity: 3,
    apply: (h, m, s) => {
      if (![h, m, s].every((n) => Number.isSafeInteger(n) && n >= 0) || m >= 60 || s >= 60)
        reject('calculation')
      return h * 3600 + m * 60 + s
    },
  },
  TOTALHOURS: {
    signature: 'numeric',
    description: 'Convert whole seconds to hours.',
    example: 'TOTALHOURS(30600)',
    arity: 1,
    apply: (s) => total(s, 3600),
  },
  TOTALMINUTES: {
    signature: 'numeric',
    description: 'Convert whole seconds to minutes.',
    example: 'TOTALMINUTES(90)',
    arity: 1,
    apply: (s) => total(s, 60),
  },
  ROUND: {
    signature: 'numeric',
    description: 'Round to a decimal scale with ties away from zero.',
    example: 'ROUND(2.675, 2)',
    arity: 2,
    apply: round,
  },
}

export function scalarCall(id: string, args: Term[]) {
  const fn = own(functions, id)
  switch (fn.signature) {
    case 'state':
      if (args.length !== 1) reject('type')
      return term('boolean', (run) => valueState(args[0], run) === fn.state)
    case 'predicate':
      if (args.length !== 1) reject('type')
      return term('boolean', (run) => fn.apply(args[0].get(run)))
    case 'matching': {
      if (args.length !== 2) reject('type')
      const [left, right] = args
      return term(same(left.type, right.type), (run) => fn.apply(left.get(run), right.get(run)))
    }
    case 'numeric':
      if (args.length !== fn.arity) reject('type')
      for (const arg of args) same('number', arg.type)
      return term('number', (run) => {
        const values = args.map((arg) => arg.get(run))
        return values.every((v) => typeof v === 'number') ? fn.apply(...values) : null
      })
  }
}

const transforms: Readonly<Record<string, (text: string) => string>> = {
  trim: (text) => text.trim(),
  toUpperCase: (text) => text.toUpperCase(),
  toLowerCase: (text) => text.toLowerCase(),
}

// No argument list denotes property access. Never dispatch through text[id].
export function textMember(id: string, receiver: Term, args?: Term[], optional = false) {
  same('string', receiver.type)
  if (!args) {
    if (id !== 'length') reject('binding')
    return term('number', (run) => {
      const text = receiver.get(run) as string | null
      return text === null ? null : text.length
    })
  }
  if (id === 'includes') {
    if (args.length !== 1) reject('type')
    same('string', args[0].type)
    return term('boolean', (run) => {
      const text = receiver.get(run) as string | null
      if (optional && text === null) return null
      const search = args[0].get(run) as string | null
      return text === null || search === null ? null : text.includes(search)
    })
  }
  const transform = own(transforms, id)
  if (args.length) reject('type')
  return term('string', (run) => {
    const text = receiver.get(run) as string | null
    return text === null ? null : transform(text)
  })
}
