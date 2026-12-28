import { expect, test } from 'vitest'
import { trainingDuration as duration } from './duration'

test.each([
  ['08:30', 30600],
  ['09:15', 33300],
  ['27:30', 99000],
  ['00:01', 60],
  ['105:03', 378180],
] as const)('typing and clipboard round trip %s', (text, seconds) => {
  expect(duration.parse(text)).toBe(seconds)
  expect(duration.fromClipboard(text)).toBe(seconds)
  expect(duration.format(seconds)).toBe(text)
  expect(duration.toClipboard(seconds)).toBe(text)
})

test.each([
  '',
  ' ',
  '00:00',
  '00:60',
  '-1:15',
  '08:3',
  '1.5:30',
  '09:15:00',
  '08:30\t09:15',
  '9999999999999999:00',
])('rejects invalid entry %j', (text) => {
  expect(() => duration.parse(text)).toThrow()
  expect(() => duration.fromClipboard(text)).toThrow()
})

test.each([0, -60, 1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1])(
  'rejects unrepresentable seconds %s',
  (seconds) => {
    expect(() => duration.format(seconds)).toThrow()
  },
)
