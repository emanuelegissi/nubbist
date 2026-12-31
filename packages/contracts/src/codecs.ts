// SQLite storage classes arrive as distinct JS types with readBigInts enabled.
// Each codec must check its inputs at runtime, including values from JSON.
export interface FieldCodec<Storage, Value> {
  decode(stored: unknown): Value
  encode(value: Value): Storage
}

type Fault = 'storage_class' | 'invalid_value' | 'overflow' | 'precision_loss' | 'null_not_allowed'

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
  if (!('value' in entry) || entry.value === undefined) throw new ConversionError('invalid_value')
  if (entry.value !== null) return codec.encode(entry.value)
  if (!nullable) throw new ConversionError('null_not_allowed')
  return null
}
