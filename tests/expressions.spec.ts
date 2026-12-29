import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { build } from 'vite'

test('the same training expressions and errors agree in Node and Chromium', async ({ page }) => {
  const entry = 'packages/expressions/tests/parity.ts'
  const expected = JSON.parse(execFileSync(process.execPath, [entry], { encoding: 'utf8' }))
  const builds = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, lib: { entry, name: 'Parity', formats: ['iife'] } },
  })
  const bundle = Array.isArray(builds) ? builds[0] : builds
  if (!('output' in bundle)) throw new Error('Expected one test bundle')
  const script = bundle.output[0]
  if (script.type !== 'chunk') throw new Error('Missing test entry')
  const output = page.waitForEvent('console')
  await page.addScriptTag({ content: script.code })
  expect(JSON.parse((await output).text())).toEqual(expected)
})
