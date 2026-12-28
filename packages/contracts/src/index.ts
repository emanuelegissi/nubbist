import { z } from 'zod'

const v = z.literal(0)
const session = z.uuid()
const key = z.string().regex(/^[1-9]\d{0,8}$/)
const config = z.strictObject({ group: z.enum(['safety', 'technical']) })
const i18n = z.strictObject({
  language: z.enum(['en', 'it']),
  locale: z.enum(['en-US', 'it-IT']),
  timeZone: z.literal('Europe/Rome'),
})
const course = z.strictObject({
  key,
  title: z.string().min(1).max(80),
  startsOn: z.iso.date(),
})
const digest = z.string().regex(/^[A-Za-z0-9+/]{43}=$/)
export const manifest = z.strictObject({
  id: z.literal('org.nubbist.table'),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  v,
  script: digest,
  style: digest,
  capabilities: z.tuple([z.literal('courses'), z.literal('selectedRecord')]),
})
export const assets = z.strictObject({ script: z.string(), style: z.string() })
export const records = z.array(course).max(10)
export const hello = z.strictObject({ v, type: z.literal('hello'), session })
export const init = z.strictObject({ v, type: z.literal('init'), session, config, i18n })
const dispose = z.strictObject({ v, type: z.literal('dispose') })
export const fromWidget = z.discriminatedUnion('type', [
  z.strictObject({ v, type: z.literal('ready'), session }),
  z.strictObject({ v, type: z.literal('query'), query: z.literal('courses') }),
  z.strictObject({ v, type: z.literal('selectedRecord'), key }),
  dispose,
])
export const fromHost = z.discriminatedUnion('type', [
  init,
  z.strictObject({ v, type: z.literal('locale'), i18n }),
  z.strictObject({ v, type: z.literal('records'), records }),
  dispose,
])
export type Config = z.infer<typeof config>
export type LocaleContext = z.infer<typeof i18n>
export type Course = z.infer<typeof course>
export type WidgetMessage = z.infer<typeof fromWidget>
export type HostMessage = z.infer<typeof fromHost>
