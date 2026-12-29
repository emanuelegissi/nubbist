import { languages, locales } from '@nubbist/i18n'
import { z } from 'zod'

const v = z.literal(0)
const session = z.uuid()
export const recordKey = z.string().regex(/^[1-9]\d{0,8}$/)
const config = z.strictObject({ group: z.enum(['safety', 'technical', 'units']) })
const i18n = z.strictObject({
  language: z.enum(languages),
  locale: z.enum(locales),
  timeZone: z.literal('Europe/Rome'),
})
export const preferences = z.strictObject({
  language: i18n.shape.language.nullable(),
  locale: i18n.shape.locale.nullable(),
})
export const preferenceUpdate = preferences
  .partial()
  .refine((value) => Object.keys(value).length > 0)
const seconds = z.int().positive().multipleOf(60)
export const durationUpdate = z.strictObject({
  key: recordKey,
  expectedSeconds: seconds,
  durationSeconds: seconds,
})
export type DurationUpdate = z.infer<typeof durationUpdate>
const sample = z
  .number()
  .refine((value) => Math.abs(value) < 1e12 && Number(value.toFixed(2)) === value)
export const sampleUpdate = z.strictObject({ key: recordKey, expectedSample: sample, sample })
export type SampleUpdate = z.infer<typeof sampleUpdate>
export const detail = z.strictObject({
  key: recordKey,
  sample,
  title: z.string().min(1).max(80),
  startsOn: z.iso.date(),
  employee: z.string().min(1).max(80),
  durationSeconds: seconds,
})
export const unitLimit = 100
export const unit = z.strictObject({
  key: recordKey,
  parentId: recordKey.nullable(),
  name: z.string().min(1).max(80),
  type: z.string().min(1).max(80),
  staff: z.int().nonnegative(),
})
export type Unit = z.infer<typeof unit>
export const unitResult = z.strictObject({
  rows: z.array(unit).max(unitLimit),
  complete: z.boolean(),
})
export type UnitResult = z.infer<typeof unitResult>
export const staffUpdate = z.strictObject({
  key: recordKey,
  expectedStaff: unit.shape.staff,
  staff: unit.shape.staff,
})
export type StaffUpdate = z.infer<typeof staffUpdate>
const recordDetail = z.union([detail, unit])
export type Detail = z.infer<typeof recordDetail>
const course = detail.extend({
  canEdit: z.boolean(),
})
const digest = z.string().regex(/^[A-Za-z0-9+/]{43}=$/)
const bundle = z.strictObject({
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  v,
  script: digest,
  style: digest,
  field: z
    .strictObject({
      id: z.literal('org.example.training-duration'),
      name: z.literal('Training duration'),
      version: z.literal('0.1.0'),
      kind: z.literal('field'),
      sdkVersion: z.literal('0'),
      entry: z.literal('index.js'),
      types: z.tuple([z.literal('duration')]),
      contexts: z.tuple([z.literal('table'), z.literal('card')]),
      capabilities: z.tuple([]),
      hash: digest,
    })
    .nullable(),
})
export const manifest = z.discriminatedUnion('id', [
  bundle.extend({
    id: z.literal('org.nubbist.tree-table'),
    field: z.null(),
    capabilities: z.tuple([
      z.literal('units'),
      z.literal('selectedRecord'),
      z.literal('updateStaff'),
    ]),
  }),
  bundle.extend({
    id: z.literal('org.nubbist.card'),
    capabilities: z.tuple([z.literal('record')]),
  }),
  bundle.extend({
    id: z.literal('org.nubbist.table'),
    capabilities: z.tuple([
      z.literal('courses'),
      z.literal('selectedRecord'),
      z.literal('updateDuration'),
      z.literal('updateSample'),
    ]),
  }),
])
export const assets = z.strictObject({
  script: z.string(),
  style: z.string(),
  field: z.string().nullable(),
})
export const records = z.array(course).max(1000)
export const hello = z.strictObject({ v, type: z.literal('hello'), session })
export const init = z.strictObject({ v, type: z.literal('init'), session, config, i18n })
const dispose = z.strictObject({ v, type: z.literal('dispose') })
export const fromWidget = z.discriminatedUnion('type', [
  z.strictObject({ v, type: z.literal('ready'), session }),
  z.strictObject({ v, type: z.literal('query'), query: z.enum(['courses', 'units']) }),
  z.strictObject({ v, type: z.literal('selectedRecord'), key: recordKey.nullable() }),
  z.strictObject({
    v,
    type: z.literal('queryRecord'),
    key: recordKey,
    revision: z.int().positive(),
  }),
  z.strictObject({ v, type: z.literal('updateStaff'), update: staffUpdate }),
  z.strictObject({ v, type: z.literal('updateSample'), update: sampleUpdate }),
  z.strictObject({ v, type: z.literal('updateDuration'), update: durationUpdate }),
  dispose,
])
export const fromHost = z.discriminatedUnion('type', [
  init,
  z.strictObject({
    v,
    type: z.literal('record'),
    key: recordKey.nullable(),
    revision: z.int().positive(),
  }),
  z.strictObject({
    v,
    type: z.literal('recordResult'),
    record: recordDetail.nullable(),
    revision: z.int().positive(),
  }),
  z.strictObject({ v, type: z.literal('locale'), i18n }),
  z.strictObject({ v, type: z.literal('records'), records }),
  z.strictObject({ v, type: z.literal('units'), result: unitResult }),
  z.strictObject({ v, type: z.literal('staffResult'), ok: z.boolean() }),
  z.strictObject({ v, type: z.literal('sampleResult'), ok: z.boolean() }),
  z.strictObject({ v, type: z.literal('durationResult'), ok: z.boolean() }),
  dispose,
])
export type Config = z.infer<typeof config>
export type LocaleContext = z.infer<typeof i18n>
export type Course = z.infer<typeof course>
export type WidgetMessage = z.infer<typeof fromWidget>
export type HostMessage = z.infer<typeof fromHost>
