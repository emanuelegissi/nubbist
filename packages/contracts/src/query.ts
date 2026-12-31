import { z } from 'zod'
import { int64 } from './codecs.ts'

// The first authorized source has one immutable INTEGER key component.
export const courseEntity = {
  id: 'courses',
  fields: { id: 'integer', title: 'text' },
  primaryKey: ['id'],
} as const
const integer = z.string().refine((value) => {
  try {
    int64.encode(value)
    return true
  } catch {
    return false
  }
})
export const courseKey = z.tuple([
  z.strictObject({ column: z.literal('id'), type: z.literal('integer'), value: integer }),
])
export const courseQuery = z.strictObject({
  entity: z.literal(courseEntity.id),
  limit: z.int().min(1).max(100),
  after: courseKey.optional(),
})
export type CourseQuery = z.infer<typeof courseQuery>
export type CourseKey = z.infer<typeof courseKey>
export type CourseWindow = {
  rows: {
    key: CourseKey
    title:
      | { state: 'valid'; value: string }
      | { state: 'invalid' }
      | { state: 'null' }
      | { state: 'error' }
  }[]
  complete: boolean
  next?: CourseKey
}
