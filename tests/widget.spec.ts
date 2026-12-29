import { expect, test } from '@playwright/test'
import { cell, clickCell } from './grid.js'

test('isolated Table instances preserve their own selection across language changes', async ({
  page,
}) => {
  await page.goto('/?demo')
  const safety = page.frameLocator('[data-widget=safety] iframe')
  const technical = page.frameLocator('[data-widget=technical] iframe')
  const keys = page.locator('output')
  await clickCell(page, safety, 1, 0)
  await expect(keys).toHaveText(['102', '—'])
  await clickCell(page, technical, 2, 0)
  await expect(keys).toHaveText(['102', '203'])
  await page.getByText('Italiano').click()
  await expect(safety.locator('[role=columnheader]').nth(3)).toHaveText('Data di inizio')
  await expect(technical.locator('[role=columnheader]').nth(3)).toHaveText('Data di inizio')
  await expect(cell(safety, 1, 0)).toHaveAttribute('aria-selected', 'true')
  await expect(cell(technical, 2, 0)).toHaveAttribute('aria-selected', 'true')
  await expect(keys).toHaveText(['102', '203'])
})

test('sandbox blocks host DOM, session data and network access', async ({ page }) => {
  await page.goto('/?demo')
  await page.context().addCookies([{ name: 'test', value: 'private', url: page.url() }])
  await page.evaluate(() => {
    sessionStorage.setItem('test', 'private')
    localStorage.setItem('test', 'private')
  })
  const frame = page.frameLocator('[data-widget=safety] iframe')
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
        event.source !==
          document.querySelector<HTMLIFrameElement>('[data-widget=safety] iframe')?.contentWindow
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
  await page.goto('/?demo')
  await clickCell(page, page.frameLocator('[data-widget=safety] iframe'), 1, 0)
  await page.evaluate(() => window.dispatchEvent(new Event('invalid-selection')))
  await expect(page.getByText('Could not load', { exact: false })).toBeVisible()
  await clickCell(page, page.frameLocator('[data-widget=technical] iframe'), 1, 0)
  await expect(page.locator('output')).toHaveText(['—', '202'])
})

test('an altered bundle cannot initialize and times out', async ({ page }) => {
  await page.clock.install()
  await page.route('**/api/widgets/table/*', async (route) => {
    const response = await route.fetch()
    const files = await response.json()
    await route.fulfill({ json: { ...files, script: `${files.script}\n// changed` } })
  })
  await page.goto('/?demo')
  await expect(page.locator('[data-widget]:not([data-widget=card]) iframe[srcdoc]')).toHaveCount(2)
  await page.clock.fastForward(8000)
  await expect(page.getByText('Could not load', { exact: false })).toHaveCount(2)
  await expect(page.locator('[data-widget]:not([data-widget=card]) iframe')).toHaveCount(0)
})

test('replacing a frame revokes its selection and leaves the other instance usable', async ({
  page,
}) => {
  await page.goto('/?demo')
  await clickCell(page, page.frameLocator('[data-widget=safety] iframe'), 1, 0)
  await expect(page.locator('[data-widget=safety] output')).toHaveText('102')
  const card = page.frameLocator('[data-widget=card] iframe').locator('main')
  await expect(card).toContainText('First aid')
  await page.locator('[data-widget=safety] iframe').evaluate((frame: HTMLIFrameElement) => {
    frame.srcdoc = '<!doctype html><title>Replacement</title>'
  })
  await expect(page.locator('[data-widget=safety] iframe')).toHaveCount(0)
  await expect(page.locator('[data-widget=safety] output')).toHaveText('—')
  await expect(card).toContainText('Select a course')
  await clickCell(page, page.frameLocator('[data-widget=technical] iframe'), 2, 0)
  await expect(page.locator('[data-widget=technical] output')).toHaveText('203')
})
