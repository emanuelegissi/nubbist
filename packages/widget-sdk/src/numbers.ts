import type { LocaleContext } from '@nubbist/contracts'

type Locale = LocaleContext['locale']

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

// A decimal with a lone group separator (1,234 or 1.234) could be a
// foreign decimal. Require the fractional part in that case.
export function parseNumber(text: string, locale: Locale, kind: 'integer' | 'decimal') {
  if (text.length > 32) return
  const raw = text.trim()
  const group = locale === 'en-US' ? ',' : '.'
  const decimal = locale === 'en-US' ? '.' : ','
  const negative = raw.startsWith('-')
  const parts = (negative ? raw.slice(1) : raw).split(decimal)
  const [whole, fraction] = parts
  if (
    parts.length > 2 ||
    (fraction !== undefined && (kind === 'integer' || !/^\d{1,2}$/.test(fraction)))
  )
    return
  const groups = whole.split(group)
  if (groups.length === 1) {
    if (!/^\d+$/.test(whole)) return
  } else {
    if (kind === 'decimal' && groups.length === 2 && fraction === undefined) return
    if (!/^[1-9]\d{0,2}$/.test(groups[0]) || groups.slice(1).some((g) => !/^\d{3}$/.test(g))) return
  }
  const digits = groups.join('')
  // Keep the sample within twelve whole digits so hundredths survive a round trip.
  if (kind === 'decimal' && digits.length > 12) return
  const value = Number(digits + (fraction ? `.${fraction}` : ''))
  if (kind === 'integer' && !Number.isSafeInteger(value)) return
  return negative && value !== 0 ? -value : value
}
