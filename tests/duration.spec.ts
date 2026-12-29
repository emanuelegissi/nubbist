import { expect, type Locator, test } from '@playwright/test'
import { clickCell, cell as gridCell } from './grid.js'

async function paste(target: Locator, text: string) {
  await target.evaluate((element, value) => {
    const data = new DataTransfer()
    data.setData('text/plain', value)
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  }, text)
}

test('the sandbox saves, reloads and copies elapsed durations', async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener('nubbist:training-duration', () => {
      const data = document.documentElement.dataset
      data.durationLoads = String(Number(data.durationLoads ?? 0) + 1)
    })
  })
  await page.goto('/?demo')
  const frame = page.frameLocator('[data-widget=safety] iframe')
  const cell = gridCell(frame, 0, 2)
  const card = page.frameLocator('[data-widget=card] iframe')
  const input = frame.getByRole('dialog').getByRole('textbox')
  for (const [text, seconds] of [
    ['08:30', 30600],
    ['09:15', 33300],
    ['27:30', 99000],
  ] as const) {
    await clickCell(page, frame, 0, 0)
    await expect(gridCell(frame, 0, 0)).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(gridCell(frame, 0, 1)).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(cell).toBeFocused()
    if (text === '27:30') await paste(cell, text)
    else {
      await page.keyboard.press('Enter')
      await input.fill(text)
    }
    await expect(input).toHaveValue(text)
    await expect(card.getByRole('heading')).toHaveText('Fire safety')
    const request = page.waitForRequest((r) => r.method() === 'PATCH')
    await input.press('Enter')
    expect((await request).postDataJSON().durationSeconds).toBe(seconds)
    await expect(frame.getByRole('dialog')).toHaveCount(0)
    await expect(cell).toBeFocused()
    await expect(card.locator('dd').last()).toHaveText(text)
    await page.reload()
    await clickCell(page, frame, 0, 2)
    await expect(cell).toBeFocused()
    await expect(cell).toHaveText(text)
    expect(
      await cell.evaluate((element) => {
        const data = new DataTransfer()
        element.dispatchEvent(
          new ClipboardEvent('copy', { clipboardData: data, cancelable: true, bubbles: true }),
        )
        return data.getData('text/plain')
      }),
    ).toBe(text)
  }
  await expect(page.locator('[data-widget] iframe')).toHaveCount(3)
  await expect(frame.locator('html')).toHaveAttribute('data-duration-loads', '1')
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('Enter')
  await input.fill('00:01')
  await input.press('ControlOrMeta+v')
  await expect(input).toHaveValue('27:30')
  await input.press('Escape')
})

test('localized validation, presets, adjustment, failed save and cancellation preserve the original', async ({
  page,
}) => {
  await page.goto('/?demo')
  const frame = page.frameLocator('[data-widget=safety] iframe')
  const card = page.frameLocator('[data-widget=card] iframe')
  let reads = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/safety/102')) reads++
  })
  const cell = gridCell(frame, 1, 2)
  const dialog = frame.getByRole('dialog')
  const input = dialog.getByRole('textbox')
  await clickCell(page, frame, 1, 2, 2)
  await expect(input).toHaveValue('08:30')
  await expect(card.locator('dd').last()).toHaveText('08:30')
  await expect(dialog.getByRole('status')).toContainText('00:30')
  await dialog.getByText('08:00').click()
  await expect(dialog.getByRole('status')).toHaveText('')
  await dialog.getByText('+15').click()
  await expect(input).toHaveValue('08:15')
  await dialog.getByText('−15').click()
  await expect(input).toHaveValue('08:00')
  await input.fill('00:00')
  await input.press('Enter')
  await expect(dialog.getByRole('status')).toContainText('greater than zero')
  await paste(input, '09:60')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await page.getByText('Italiano').click()
  await expect(input).toHaveValue('09:60')
  await expect(dialog.getByRole('status')).toContainText('Usa HH:MM')
  await paste(input, '09:15')
  await page.route('**/api/fixtures/safety', (r) =>
    r.request().method() === 'PATCH' ? r.fulfill({ status: 409 }) : r.continue(),
  )
  await dialog.getByText('Salva').click()
  await expect(dialog.getByRole('status')).toContainText('Salvataggio non confermato')
  await expect(input).toHaveValue('09:15')
  await input.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(cell).toBeFocused()
  await page.keyboard.press('Enter')
  await dialog.getByText('10:00').click()
  await dialog.getByText('Annulla').click()
  await expect(card.locator('dd').last()).toHaveText('08:30')
  expect(reads).toBe(1)
  await page.reload()
  await expect(cell).toHaveText('08:30')
  await expect(gridCell(frame, 2, 2)).toHaveAttribute('aria-readonly', 'true')
})

test('both final durations are read-only in both languages', async ({ page }) => {
  await page.goto('/?demo')
  for (const [frame, course, value] of [
    [page.frameLocator('[data-widget=safety] iframe'), 'Risk assessment', '04:00'],
    [page.frameLocator('[data-widget=technical] iframe'), 'Database design', '10:00'],
  ] as const) {
    const duration = gridCell(frame, 2, 2)
    await expect(gridCell(frame, 2, 0)).toHaveText(course)
    await expect(duration).toHaveText(value)
    await expect(duration).toHaveAttribute('aria-readonly', 'true')
    await clickCell(page, frame, 2, 2, 2)
    await expect(duration).toBeFocused()
    await page.keyboard.press('Enter')
    await paste(duration, '03:00')
    await expect(frame.getByRole('dialog')).toHaveCount(0)
    await page.getByText('Italiano').click()
    await expect(frame.locator('[role=columnheader]').nth(2)).toHaveText('Durata')
    await expect(duration).toHaveText(value)
    await expect(duration).toHaveAttribute('aria-readonly', 'true')
    await page.getByText('English').click()
  }
})

test('a modified field module stays blocked and leaves the Table read-only', async ({ page }) => {
  await page.route('**/api/widgets/table/*', async (route) => {
    const files = await (await route.fetch()).json()
    await route.fulfill({ json: { ...files, field: `${files.field}\n// changed` } })
  })
  await page.goto('/?demo')
  const frame = page.frameLocator('[data-widget=safety] iframe')
  await clickCell(page, frame, 0, 0)
  await expect(frame.getByRole('status')).toHaveText('Editor unavailable')
  await expect(
    frame.locator('[role=gridcell]').filter({ hasText: 'Editor unavailable' }),
  ).toHaveCount(3)
  await clickCell(page, frame, 0, 2, 2)
  await expect(gridCell(frame, 0, 2)).toHaveAttribute('aria-readonly', 'true')
  await expect(frame.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('[data-widget=safety] output')).toHaveText('101')
})

test('a missing field build leaves the grid selectable', async ({ page }) => {
  await page.route('**/api/widgets/table**', async (route) => {
    const data = await (await route.fetch()).json()
    await route.fulfill({ json: { ...data, field: null } })
  })
  await page.goto('/?demo')
  const frame = page.frameLocator('[data-widget=safety] iframe')
  await expect(frame.getByRole('status')).toHaveText('Editor unavailable')
  await clickCell(page, frame, 1, 2, 2)
  await expect(page.locator('[data-widget=safety] output')).toHaveText('102')
  await expect(frame.getByRole('dialog')).toHaveCount(0)
})
