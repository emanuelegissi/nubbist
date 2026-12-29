import { expect, test } from 'vitest'
import { formatNumber, parseNumber } from './numbers'

test.each([
  [1234.56, '1,234.56', '1.234,56'],
  [-1234567.8, '-1,234,567.80', '-1.234.567,80'],
  [0, '0.00', '0,00'],
  [999999999999.99, '999,999,999,999.99', '999.999.999.999,99'],
] as const)('round trips %s in both locales', (value, en, it) => {
  for (const [locale, text] of [
    ['en-US', en],
    ['it-IT', it],
  ] as const) {
    expect(formatNumber(value, locale, 'decimal')).toBe(text)
    expect(parseNumber(text, locale, 'decimal')).toBe(value)
  }
})

test('accepts ungrouped decimals and normalizes signed zero', () => {
  expect(parseNumber('1234.56', 'en-US', 'decimal')).toBe(1234.56)
  expect(parseNumber('1234,56', 'it-IT', 'decimal')).toBe(1234.56)
  expect(parseNumber('-0', 'it-IT', 'decimal')).toBe(0)
})

test.each([
  '',
  '1,234',
  '1.234',
  '1,2,3',
  '1.2.3',
  '1 234',
  '1e2',
  'NaN',
  'Infinity',
  '--1',
  '1,23.45',
  '1.23,45',
  '1.',
  '0,000.00',
  '1000000000000',
  '1\t2',
])('rejects invalid or ambiguous %j', (text) => {
  for (const locale of ['en-US', 'it-IT'] as const)
    expect(parseNumber(text, locale, 'decimal')).toBeUndefined()
})

test('an integer accepts its own grouping but never fractions or unsafe values', () => {
  expect(parseNumber('12.345', 'it-IT', 'integer')).toBe(12345)
  expect(formatNumber(12345, 'it-IT', 'integer')).toBe('12.345')
  expect(parseNumber('1,5', 'it-IT', 'integer')).toBeUndefined()
  expect(parseNumber('9007199254740992', 'en-US', 'integer')).toBeUndefined()
})
