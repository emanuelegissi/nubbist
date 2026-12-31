import { isCalendarDate } from '@nubbist/i18n'

// SQLite storage classes arrive as distinct JS types with readBigInts enabled.
// Each codec must check its inputs at runtime, including values from JSON.
export interface FieldCodec<Storage, Value> {
  readonly readOnly?: true
  decode(stored: unknown): Value
  encode(value: Value): Storage
}

type Fault =
  | 'storage_class'
  | 'invalid_value'
  | 'overflow'
  | 'precision_loss'
  | 'null_not_allowed'
  | 'read_only'

export class ConversionError extends Error {
  readonly code: Fault
  constructor(code: Fault) {
    super(code)
    this.code = code
  }
}

function integer(value: unknown): bigint {
  if (typeof value !== 'bigint') throw new ConversionError('storage_class')
  if (value < -(1n << 63n) || value >= 1n << 63n) throw new ConversionError('overflow')
  return value
}

// Canonical decimal strings preserve every signed SQLite integer across JSON.
export const int64: FieldCodec<bigint, string> = {
  decode: (stored) => integer(stored).toString(),
  encode(value) {
    if (typeof value !== 'string' || value.length > 20 || !/^(?:0|-?[1-9][0-9]*)$/.test(value))
      throw new ConversionError('invalid_value')
    return integer(BigInt(value))
  },
}

function approximate(value: number) {
  if (!Number.isFinite(value)) throw new ConversionError('invalid_value')
  // Match the SQLite adapter's binding range, including on reads.
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) throw new ConversionError('overflow')
  return value === 0 ? 0 : value
}

export const real: FieldCodec<number, number> = {
  decode(stored) {
    if (typeof stored !== 'number') throw new ConversionError('storage_class')
    return approximate(stored)
  },
  encode: approximate,
}

export type ExactAmount = { amount: string; unit: string }

// Scale counts fractional digits in the semantic unit. Percentages use a
// fraction (0.125 means 12.5%). Only presentation applies the percent sign.
export function scaledInteger({
  scale,
  unit,
}: {
  scale: number
  unit: string
}): FieldCodec<bigint, ExactAmount> {
  // Bound padding to the fraction digit range supported by Intl.NumberFormat.
  if (
    !Number.isInteger(scale) ||
    scale < 0 ||
    scale > 100 ||
    typeof unit !== 'string' ||
    !unit ||
    unit.trim() !== unit
  )
    throw new ConversionError('invalid_value')

  return {
    decode(stored) {
      const n = integer(stored)
      const digits = (n < 0n ? -n : n).toString().padStart(scale + 1, '0')
      const magnitude = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits
      return { amount: n < 0n ? `-${magnitude}` : magnitude, unit }
    },
    encode(value) {
      if (value?.unit !== unit || typeof value.amount !== 'string')
        throw new ConversionError('invalid_value')
      const { amount } = value
      // At most a sign, 19 whole digits, a point and the declared fraction.
      if (amount.length > 21 + scale || !/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(amount))
        throw new ConversionError('invalid_value')
      const [whole, fraction = ''] = amount.split('.')
      if (fraction.length > scale) throw new ConversionError('precision_loss')
      return integer(BigInt(whole + fraction.padEnd(scale, '0')))
    },
  }
}

export const booleanInteger: FieldCodec<bigint, boolean> = {
  decode(stored) {
    const n = integer(stored)
    if (n !== 0n && n !== 1n) throw new ConversionError('invalid_value')
    return n === 1n
  },
  encode(value) {
    if (typeof value !== 'boolean') throw new ConversionError('invalid_value')
    return value ? 1n : 0n
  },
}

function duration(unit: bigint): FieldCodec<bigint, number> {
  return {
    decode(stored) {
      const seconds = integer(stored) * unit
      if (seconds < BigInt(Number.MIN_SAFE_INTEGER) || seconds > BigInt(Number.MAX_SAFE_INTEGER))
        throw new ConversionError('overflow')
      return Number(seconds)
    },
    encode(seconds) {
      if (typeof seconds !== 'number' || !Number.isFinite(seconds))
        throw new ConversionError('invalid_value')
      if (!Number.isInteger(seconds)) throw new ConversionError('precision_loss')
      if (!Number.isSafeInteger(seconds)) throw new ConversionError('overflow')
      const exact = BigInt(seconds)
      if (exact % unit !== 0n) throw new ConversionError('precision_loss')
      return exact / unit
    },
  }
}

export const durationMinutes = duration(60n)
export const durationSeconds = duration(1n)

export type CellState<T> =
  | { state: 'valid'; value: T }
  | { state: 'null' }
  | { state: 'invalid'; reason: Fault }
  | { state: 'error'; message: 'overflow' | 'conversion_failed' }

// Only call for authorized, projected cells. Do not copy raw input or exceptions into diagnostics.
export function decodeCell<T>(codec: FieldCodec<unknown, T>, stored: unknown): CellState<T> {
  if (stored === null) return { state: 'null' }
  if (stored === undefined) return { state: 'error', message: 'conversion_failed' }
  try {
    return { state: 'valid', value: codec.decode(stored) }
  } catch (error) {
    if (!(error instanceof ConversionError)) return { state: 'error', message: 'conversion_failed' }
    if (error.code === 'overflow') return { state: 'error', message: 'overflow' }
    return { state: 'invalid', reason: error.code }
  }
}

// Undefined output means skip this field entirely. Explicit undefined is never a write value.
export function encodeField<Storage, Value>(
  codec: FieldCodec<Storage, Value>,
  changes: Readonly<Record<string, unknown>>,
  field: string,
  nullable: boolean,
): Storage | null | undefined {
  const entry = Object.getOwnPropertyDescriptor(changes, field)
  if (!entry) return undefined
  if (codec.readOnly) throw new ConversionError('read_only')
  if (!('value' in entry) || entry.value === undefined) throw new ConversionError('invalid_value')
  if (entry.value !== null) return codec.encode(entry.value)
  if (!nullable) throw new ConversionError('null_not_allowed')
  return null
}

function validatedText(valid: (text: string) => boolean): FieldCodec<string, string> {
  function check(value: string) {
    if (typeof value !== 'string' || /[\uD800-\uDFFF]/u.test(value) || !valid(value))
      throw new ConversionError('invalid_value')
    return value
  }
  return {
    decode(stored) {
      if (typeof stored !== 'string') throw new ConversionError('storage_class')
      return check(stored)
    },
    encode: check,
  }
}

export const dateOnly = validatedText(isCalendarDate)
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/
export const timeOnly = validatedText((text) => clock.test(text))

// One instant convention for both storage mappings: UTC, whole seconds.
export const utcInstant = validatedText(
  (text) =>
    text.length === 20 &&
    text[10] === 'T' &&
    text[19] === 'Z' &&
    isCalendarDate(text.slice(0, 10)) &&
    clock.test(text.slice(11, 19)),
)
const firstSecond = BigInt(Date.parse('0001-01-01T00:00:00Z') / 1000)
const lastSecond = BigInt(Date.parse('9999-12-31T23:59:59Z') / 1000)
export const unixSeconds: FieldCodec<bigint, string> = {
  decode(stored) {
    const seconds = integer(stored)
    if (seconds < firstSecond || seconds > lastSecond) throw new ConversionError('overflow')
    return new Date(Number(seconds) * 1000).toISOString().replace('.000Z', 'Z')
  },
  encode(value) {
    return BigInt(Date.parse(utcInstant.encode(value)) / 1000)
  },
}

export const text = validatedText(() => true)

// Parse only to check syntax. Re-serializing could round numbers or discard duplicate keys.
export const jsonText = validatedText((value) => {
  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
})

export function booleanText(tokens: { true: string; false: string }): FieldCodec<string, boolean> {
  if (!tokens) throw new ConversionError('invalid_value')
  const yes = text.encode(tokens.true)
  const no = text.encode(tokens.false)
  if (yes === no) throw new ConversionError('invalid_value')
  return {
    decode(stored) {
      const token = text.decode(stored)
      if (token !== yes && token !== no) throw new ConversionError('invalid_value')
      return token === yes
    },
    encode(value) {
      if (typeof value !== 'boolean') throw new ConversionError('invalid_value')
      return value ? yes : no
    },
  }
}

export type FieldCode = { type: 'text' | 'integer'; value: string }

// A choice declares its allowed codes. Reference eligibility is checked separately.
export function codeCodec(
  type: FieldCode['type'],
  choices?: readonly string[],
): FieldCodec<string | bigint, FieldCode> {
  if (type !== 'text' && type !== 'integer') throw new ConversionError('invalid_value')
  const base = type === 'text' ? text : int64
  if (choices !== undefined && !Array.isArray(choices)) throw new ConversionError('invalid_value')
  const allowed = choices === undefined ? undefined : new Set(choices)
  if (allowed) {
    if (allowed.size !== choices?.length) throw new ConversionError('invalid_value')
    for (const code of allowed) base.encode(code)
  }
  function check(value: string) {
    if (allowed && !allowed.has(value)) throw new ConversionError('invalid_value')
    return value
  }
  return {
    decode(stored) {
      return { type, value: check(base.decode(stored)) }
    },
    encode(code) {
      if (code?.type !== type) throw new ConversionError('invalid_value')
      return base.encode(check(code.value))
    },
  }
}

export const binary: FieldCodec<never, { byteLength: number }> = {
  readOnly: true,
  decode(stored) {
    if (!(stored instanceof Uint8Array)) throw new ConversionError('storage_class')
    return { byteLength: stored.byteLength }
  },
  encode() {
    throw new ConversionError('read_only')
  },
}
