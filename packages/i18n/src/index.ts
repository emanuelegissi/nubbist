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
