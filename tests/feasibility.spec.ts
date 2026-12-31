import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { expect, type Locator, test } from '@playwright/test'
import { createFirstOwner } from '../apps/server/src/credentials.js'
import { openHome } from '../apps/server/src/home.js'
import { createServer } from '../apps/server/src/server.js'
import { cell, clickCell, point } from './grid.js'

async function paste(target: Locator, text: string) {
  await target.evaluate((node, value) => {
    const data = new DataTransfer()
    data.setData('text/plain', value)
    node.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  }, text)
}

test('sample typing and paste use the opening locale and refresh both displays', async ({
  page,
}) => {
  await page.goto('/?demo')
  const grid = page.frameLocator('[data-widget=safety] iframe')
  const sample = cell(grid, 0, 4)
  const input = grid.getByRole('textbox')
  const card = page.frameLocator('[data-widget=card] iframe').locator('dd').nth(2)
  const at = await point(grid, 560, 64)
  await page.mouse.dblclick(at.x, at.y)
  await expect(input).toHaveValue('1,234.56')
  await input.fill('1,234')
  await input.press('Enter')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await input.fill('-12,345.67')
  await page.getByText('Italiano').click()
  await expect(input).toHaveAccessibleName('Esempio')
  await expect(input).toHaveValue('-12,345.67')
  await paste(input, '-12.345,67')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(grid.getByRole('dialog')).toContainText('1,234.56')
  await input.fill('-12,345.67')
  async function save(expected: number, formatted: string) {
    const request = page.waitForRequest((r) => r.method() === 'PATCH')
    await input.press('Enter')
    expect((await request).postDataJSON().sample).toBe(expected)
    await expect(sample).toBeFocused()
    await expect(sample).toHaveText(formatted)
    await expect(card).toHaveText(formatted)
  }
  await save(-12345.67, '-12.345,67')
  await paste(sample, '0')
  await save(0, '0,00')
  await paste(sample, '1.234')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await paste(input, '-12.345,67')
  await save(-12345.67, '-12.345,67')
  await page.getByText('English').click()
  await expect(sample).toHaveText('-12,345.67')
  await expect(card).toHaveText('-12,345.67')
  for (const [language, raw, formatted] of [
    ['English', '1234.56', '1,234.56'],
    ['Italiano', '1234,56', '1.234,56'],
  ]) {
    await page.getByText(language).click()
    await expect(grid.locator('[role=columnheader]').last()).toHaveText(
      language === 'English' ? 'Sample' : 'Esempio',
    )
    await paste(sample, raw)
    await expect(input).toHaveValue(raw)
    await save(1234.56, formatted)
    await sample.press('Enter')
    await input.fill(raw)
    await save(1234.56, formatted)
    await sample.press('Enter')
    await paste(input, raw)
    await save(1234.56, formatted)
  }
})

test('Staff stays integral and shares grouping with the unit Card', async ({ page }) => {
  await page.goto('/?demo')
  await page.getByRole('button', { name: 'Organizational structure' }).click()
  const tree = page.frameLocator('[data-widget=units] iframe')
  const pointOnGenova = await point(tree, 500, 160)
  await page.mouse.dblclick(pointOnGenova.x, pointOnGenova.y)
  const input = tree.getByRole('textbox')
  await input.fill('12.34')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await input.fill('12,345')
  await input.press('Enter')
  const staff = cell(tree, 2, 2)
  const card = page.frameLocator('[data-widget=unitCard] iframe').locator('dd').last()
  await expect(staff).toHaveText('12,345')
  await expect(card).toHaveText('12,345')
  await page.getByText('Italiano').click()
  await expect(staff).toHaveText('12.345')
  await expect(card).toHaveText('12.345')
})

test('dragging over both frames and using the keyboard preserves the live Safety link', async ({
  page,
}) => {
  await page.goto('/?demo')
  const grid = page.frameLocator('[data-widget=safety] iframe')
  const card = page.frameLocator('[data-widget=card] iframe')
  const divider = page.getByRole('separator', { name: 'Resize Safety and course details' })
  await clickCell(page, grid, 1, 2, 2)
  const input = grid.getByRole('textbox')
  await input.fill('27:30')
  await expect(card.getByRole('heading')).toHaveText('First aid')
  const sessions = () =>
    Promise.all([grid, card].map((frame) => frame.locator('html').getAttribute('data-session')))
  const ids = await sessions()
  const width = () => page.locator('[data-widget=safety] iframe').evaluate((e) => e.clientWidth)
  const initial = await width()
  const box = await divider.boundingBox()
  if (!box) throw Error('Missing divider')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 210, y, { steps: 5 })
  await expect(divider).toHaveAttribute('aria-valuenow', '9')
  expect(await width()).toBeGreaterThan(initial)
  await page.mouse.move(x - 370, y, { steps: 10 })
  await page.mouse.up()
  await page.mouse.move(x + 150, y)
  await expect(divider).toHaveAttribute('aria-valuenow', '5')
  expect(await width()).toBeLessThan(initial)
  await expect(input).toHaveValue('27:30')
  expect(await input.evaluate((e) => document.hasFocus() && document.activeElement === e)).toBe(
    true,
  )
  await divider.focus()
  for (const [key, value] of [
    ['ArrowRight', '6'],
    ['End', '9'],
    ['Home', '5'],
    ['End', '9'],
    ['ArrowLeft', '8'],
  ]) {
    await page.keyboard.press(key)
    await expect(divider).toHaveAttribute('aria-valuenow', value)
    await expect(divider).toBeFocused()
  }
  await expect(page.locator('[data-widget=safety] output')).toHaveText('102')
  await expect(card.getByRole('heading')).toHaveText('First aid')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(divider).toBeHidden()
  await expect(card.getByRole('heading')).toHaveText('First aid')
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect(divider).toBeVisible()
  expect(await sessions()).toEqual(ids)
  await expect(input).toHaveValue('27:30')
  await input.press('Escape')
  await expect(cell(grid, 1, 2)).toBeFocused()
  await expect(card.getByRole('heading')).toHaveText('First aid')
})

test('only the signed-in host can reach the session and document APIs', async ({ page }) => {
  const endpoints = ['/api/auth/me', '/api/documents']
  const directory = mkdtempSync(resolve(tmpdir(), 'nubbist-auth-'))
  const home = resolve(directory, 'home.sqlite')
  const password = crypto.randomUUID()
  const db = openHome(home)
  try {
    await createFirstOwner(db, 'alice', password)
  } finally {
    db.close()
  }
  const app = createServer(resolve('apps/web/dist'), undefined, undefined, {
    home,
    loopbackHttp: true,
  })
  let arrivals = 0
  app.addHook('onRequest', async (request) => {
    if (endpoints.includes(request.url)) arrivals++
  })
  try {
    const origin = await app.listen({ host: '127.0.0.1', port: 0 })
    await page.goto(`${origin}/?demo`)
    const host = () =>
      page.evaluate(
        (urls) => Promise.all(urls.map(async (url) => (await fetch(url)).status)),
        endpoints,
      )
    expect(await host()).toEqual([401, 401])
    const status = await page.evaluate(async (password) => {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password }),
      })
      return response.status
    }, password)
    expect(status).toBe(200)
    expect(await page.evaluate(() => document.cookie)).toBe('')
    expect(await host()).toEqual([200, 200])
    expect(arrivals).toBe(4)
    for (const id of ['safety', 'technical', 'card']) {
      const frame = page.frameLocator(`[data-widget=${id}] iframe`)
      await expect(frame.locator('html')).toHaveAttribute('data-session', /.+/)
      expect(
        await frame.locator('body').evaluate(() => {
          try {
            return document.cookie
          } catch (error) {
            return (error as DOMException).name
          }
        }),
      ).toBe('SecurityError')
      for (const endpoint of endpoints) {
        const blocked = await frame.locator('body').evaluate(async (_, url) => {
          const violation = new Promise<string>((resolve) => {
            document.addEventListener('securitypolicyviolation', (event) => {
              if (event.blockedURI === url) resolve(event.effectiveDirective)
            })
          })
          try {
            await fetch(url, { credentials: 'include', mode: 'no-cors' })
            return false
          } catch {
            return violation
          }
        }, origin + endpoint)
        expect(blocked).toBe('connect-src')
      }
    }
    expect(await host()).toEqual([200, 200])
    expect(arrivals).toBe(6)
  } finally {
    await page.close()
    // Chromium can leave speculative connections open on this disposable server.
    app.server.closeAllConnections()
    await app.close()
    rmSync(directory, { recursive: true })
  }
})
