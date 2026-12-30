import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { dateFormatter, formatNumber, resolvePreferences } from '../src/index.ts'
import { createCatalog } from '../src/messages.ts'

test('language and regional format resolve independently in preference order', () => {
  const defaults = { language: 'it', locale: 'it-IT' }
  expect(
    resolvePreferences({ language: 'en', locale: 'it-IT' }, ['it-IT', 'en-US'], defaults),
  ).toEqual({ language: 'en', locale: 'it-IT' })
  expect(resolvePreferences({ language: null, locale: 'en-US' }, ['fr-FR', 'it-IT'])).toEqual({
    language: 'it',
    locale: 'en-US',
  })
  expect(resolvePreferences(undefined, ['en-GB', 'it-it'], defaults)).toEqual({
    language: 'en',
    locale: 'it-IT',
  })
  expect(
    resolvePreferences(
      { language: 'xx', locale: null },
      ['bad_tag', 'it-CH', 'en-US-u-nu-latn'],
      defaults,
    ),
  ).toEqual({ language: 'it', locale: 'en-US' })
  expect(resolvePreferences(undefined, ['fr-FR'], defaults)).toEqual(defaults)
  expect(resolvePreferences(undefined, [], { language: 'bad_tag', locale: 'es-ES' })).toEqual({
    language: 'en',
    locale: 'en-US',
  })
})

test('fixed translators fall back to English without changing formatting', () => {
  const catalog = createCatalog(
    'example',
    { greeting: 'Hello {{name}}', missing: 'Fallback' },
    { greeting: 'Ciao {{name}}' },
  )
  const t = catalog.getFixedT('it')
  expect(t('greeting', { name: 'Alice' })).toBe('Ciao Alice')
  expect(t('missing')).toBe('Fallback')
  expect(t('save')).toBe('Salva')
  expect(formatNumber(1234.56, 'en-US', 'decimal')).toBe('1,234.56')
  expect(formatNumber(1234.56, 'it-IT', 'decimal')).toBe('1.234,56')
  const date = Date.UTC(2026, 8, 24)
  expect(dateFormatter('it-IT', 'UTC').format(date)).not.toBe(
    dateFormatter('en-US', 'UTC').format(date),
  )
})

test.each([
  ['packages/i18n', 'common'],
  ['apps/web', 'shell'],
  ['apps/web', 'admin'],
  ['widgets/application/card', 'card'],
  ['widgets/application/table', 'table'],
  ['widgets/application/tree-table', 'tree'],
  ['widgets/field/training-duration', 'duration'],
])('%s has matching English and Italian messages and placeholders', (folder, name) => {
  function shape(language: string) {
    const path = resolve(
      import.meta.dirname,
      '../../..',
      folder,
      'locales',
      language,
      `${name}.json`,
    )
    return JSON.parse(readFileSync(path, 'utf8'), (_, value) => {
      if (typeof value !== 'string') return value
      expect(value.trim()).not.toBe('')
      return value.match(/{{\w+}}/g)?.sort() ?? []
    })
  }
  expect(shape('it')).toEqual(shape('en'))
})
