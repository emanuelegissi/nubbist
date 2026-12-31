export const languages = ['en', 'it'] as const
export const locales = ['en-US', 'it-IT'] as const
export type Language = (typeof languages)[number]
export type Locale = (typeof locales)[number]
export type Preferences = { language: Language | null; locale: Locale | null }

type Settings = { language?: string | null; locale?: string | null }

function tag(value?: string | null) {
  if (!value) return
  try {
    return new Intl.Locale(value)
  } catch {
    // Ignore malformed tags and continue through the remaining preferences.
    return
  }
}

export function resolvePreferences(
  user: Settings | undefined,
  browser: readonly string[],
  defaults?: Settings,
) {
  const language =
    [user?.language, ...browser, defaults?.language]
      .map((value) => tag(value)?.language)
      .find((value): value is Language => languages.some((language) => language === value)) ?? 'en'
  const locale =
    [user?.locale, ...browser, defaults?.locale]
      .map((value) => tag(value)?.baseName)
      .find((value): value is Locale => locales.some((locale) => locale === value)) ?? 'en-US'
  return { language, locale }
}

export function dateFormatter(locale: Locale, timeZone: string) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone })
}

const decimals = {
  'en-US': new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: true,
  }),
  'it-IT': new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: true,
  }),
}
const integers = {
  'en-US': new Intl.NumberFormat('en-US', { useGrouping: true }),
  'it-IT': new Intl.NumberFormat('it-IT', { useGrouping: true }),
}

export function formatNumber(value: number, locale: Locale, kind: 'integer' | 'decimal') {
  return (kind === 'integer' ? integers : decimals)[locale].format(value)
}

// A calendar date never passes through the user's or document's time zone.
export function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const calendarDates = {
  'en-US': dateFormatter('en-US', 'UTC'),
  'it-IT': dateFormatter('it-IT', 'UTC'),
}

export function formatDateOnly(value: string, locale: Locale) {
  if (!isCalendarDate(value)) throw new RangeError('invalid_date')
  return calendarDates[locale].format(new Date(`${value}T00:00:00Z`))
}

export function dateInput(value: string, locale: Locale) {
  if (!isCalendarDate(value)) throw new RangeError('invalid_date')
  const [year, month, day] = value.split('-')
  return locale === 'en-US' ? `${month}/${day}/${year}` : `${day}/${month}/${year}`
}

export function parseDateOnly(text: string, locale: Locale) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim())
  if (!match) return
  const [, first, second, year] = match
  const [month, day] = locale === 'en-US' ? [first, second] : [second, first]
  const value = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  if (isCalendarDate(value)) return value
}
