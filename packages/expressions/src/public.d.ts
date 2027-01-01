// Keep jsep's CommonJS-style type export out of ESM consumers.
import type { Context, Scalar, Schema } from './values.ts'

export {
  type Context,
  ExpressionError,
  failed,
  type Row,
  type Scalar,
  type Schema,
} from './values.ts'
export declare function prepare(source: string, schema: Schema): (context: Context) => Scalar
export declare function preparePolicy(
  source: string,
  schema: Schema,
  scope?: 'row' | 'page',
): (context: Context) => boolean | null
