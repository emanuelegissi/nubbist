export type Scalar = string | number | boolean | null
export type Kind = 'string' | 'number' | 'boolean'
export type Fields = Readonly<Record<string, Kind>>
type Scope = Readonly<Record<string, Kind | { one: Fields } | { many: Fields }>>
export interface Schema {
  approvedGroupIds?: ReadonlySet<string>
  variables: Readonly<Record<string, Kind | Scope>>
  entities?: Readonly<Record<string, Fields>>
}

// The caller supplies only readable data. A provider returns a complete synthetic set.
export interface Row {
  readonly [field: string]: Scalar | Row | readonly Row[] | typeof failed
}
export const failed = Symbol('failed calculation')
export interface Context {
  // Trusted decisions for this evaluation. Absence is not a negative decision.
  memberships?: Readonly<Record<string, boolean>>
  values: Row
  provider?: (entity: string) => readonly Row[]
}

export type Fault =
  'syntax' | 'binding' | 'type' | 'limit' | 'unavailable' | 'invalid' | 'calculation' | 'ambiguous'
export class ExpressionError extends Error {
  readonly code: Fault
  constructor(code: Fault) {
    super(code)
    this.code = code
  }
}
export function reject(code: Fault): never {
  throw new ExpressionError(code)
}

export function checked(value: Scalar): Scalar {
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
  )
    reject('calculation')
  if (typeof value === 'string' && value.length > 1024) reject('limit')
  return value
}

// Never follow a prototype or invoke an accessor on a supplied record.
export function own<T>(
  source: Readonly<Record<string, T>> | undefined,
  key: string,
  code: Fault = 'binding',
): T {
  const descriptor = source && Object.getOwnPropertyDescriptor(source, key)
  if (!descriptor || !('value' in descriptor) || descriptor.value === undefined) reject(code)
  return descriptor.value
}
export function row(value: unknown): Row {
  if (value === failed) reject('calculation')
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject('invalid')
  return value as Row
}
export function read(source: Row, key: string, kind: Kind): Scalar {
  return scalar(own(source, key, 'unavailable'), kind)
}

export function scalar(value: Row[string], kind: Kind): Scalar {
  if (value === failed) reject('calculation')
  if (value !== null && typeof value !== kind) reject('invalid')
  return checked(value as Scalar)
}

export interface Run extends Context {
  step(): void
}
export type Type = Kind | 'null'
export type Term = { input?: boolean; type: Type; get(run: Run): Scalar }
export function term(type: Type, get: Term['get']): Term {
  return {
    type,
    get(run) {
      run.step()
      return checked(get(run))
    },
  }
}
export function inputTerm(type: Kind, get: Term['get']): Term {
  return { ...term(type, get), input: true }
}

// Only a direct input can itself be incompatible. A computation using
// incompatible data has failed. Keep access and resource failures distinct.
export function valueState(arg: Term, run: Run) {
  try {
    return arg.get(run) === null ? 'null' : 'valid'
  } catch (error) {
    if (!(error instanceof ExpressionError)) throw error
    if (error.code === 'invalid') return arg.input ? 'invalid' : 'error'
    if (error.code === 'calculation' || error.code === 'ambiguous') return 'error'
    throw error
  }
}

export function same(a: Type, b: Type): Type {
  if (a === 'null') return b
  if (b !== 'null' && a !== b) reject('type')
  return a
}
