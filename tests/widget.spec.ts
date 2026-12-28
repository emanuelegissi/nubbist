import { expect, test } from '@playwright/test'
import { cell, clickCell } from './grid.js'

test('isolated Table instances preserve their own selection across language changes', async ({
  page,
}) => {
  await page.goto('/')
  const safety = page.frameLocator('iframe').first()
  const technical = page.frameLocator('iframe').last()
  const keys = page.locator('output')
  await clickCell(page, safety, 1, 0)
  await expect(keys).toHaveText(['102', '—'])
  await clickCell(page, technical, 2, 0)
  await expect(keys).toHaveText(['102', '203'])
  await page.getByText('Italiano').click()
  await expect(safety.locator('[role=columnheader]').last()).toHaveText('Data di inizio')
  await expect(technical.locator('[role=columnheader]').last()).toHaveText('Data di inizio')
  await expect(cell(safety, 1, 0)).toHaveAttribute('aria-selected', 'true')
  await expect(cell(technical, 2, 0)).toHaveAttribute('aria-selected', 'true')
  await expect(keys).toHaveText(['102', '203'])
})

test('sandbox blocks host DOM, session data and network access', async ({ page }) => {
  await page.goto('/')
  await page.context().addCookies([{ name: 'test', value: 'private', url: page.url() }])
  await page.evaluate(() => {
    sessionStorage.setItem('test', 'private')
    localStorage.setItem('test', 'private')
  })
  const frame = page.frameLocator('iframe').first()
  await expect(frame.locator('canvas[tabindex]')).toBeVisible()
  const blocked = await frame.locator('body').evaluate(async () => {
    const attempts = [
      () => parent.document.title,
      () => parent.sessionStorage.getItem('test'),
      () => sessionStorage.getItem('test'),
      () => localStorage.getItem('test'),
      () => document.cookie,
      () => fetch('/api/health', { mode: 'no-cors' }),
    ]
    return Promise.all(
      attempts.map(async (attempt) => {
        try {
          await attempt()
          return false
        } catch {
          return true
        }
      }),
    )
  })
  expect(blocked).toEqual([true, true, true, true, true, true])
})

test('a key from another scope closes only the offending channel', async ({ page }) => {
  // Inject a protocol violation on the host side of the real transferred port.
  await page.addInitScript(() => {
    window.addEventListener('message', (event) => {
      if (
        event.data?.type !== 'hello' ||
        event.source !== document.querySelector('iframe')?.contentWindow
      )
        return
      const port = event.ports[0]
      window.addEventListener('invalid-selection', () => {
        port.dispatchEvent(
          new MessageEvent('message', { data: { v: 0, type: 'selectedRecord', key: '201' } }),
        )
      })
    })
  })
  await page.goto('/')
  await clickCell(page, page.frameLocator('iframe').first(), 1, 0)
  await page.evaluate(() => window.dispatchEvent(new Event('invalid-selection')))
  await expect(page.getByText('Could not load', { exact: false })).toBeVisible()
  await clickCell(page, page.frameLocator('iframe'), 1, 0)
  await expect(page.locator('output')).toHaveText(['—', '202'])
})

test('an altered bundle cannot initialize and times out', async ({ page }) => {
  await page.clock.install()
  await page.route('**/api/widgets/table/*', async (route) => {
    const response = await route.fetch()
    const files = await response.json()
    await route.fulfill({ json: { ...files, script: `${files.script}\n// changed` } })
  })
  await page.goto('/')
  await expect(page.locator('iframe[srcdoc]')).toHaveCount(2)
  await page.clock.fastForward(8000)
  await expect(page.getByText('Could not load', { exact: false })).toHaveCount(2)
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('replacing a frame revokes its selection and leaves the other instance usable', async ({
  page,
}) => {
  await page.goto('/')
  await clickCell(page, page.frameLocator('iframe').first(), 1, 0)
  await expect(page.locator('output').first()).toHaveText('102')
  await page
    .locator('iframe')
    .first()
    .evaluate((frame: HTMLIFrameElement) => {
      frame.srcdoc = '<!doctype html><title>Replacement</title>'
    })
  await expect(page.locator('iframe')).toHaveCount(1)
  await expect(page.locator('output').first()).toHaveText('—')
  await clickCell(page, page.frameLocator('iframe'), 2, 0)
  await expect(page.locator('output').last()).toHaveText('203')
})
