import { expect, type Locator, test } from '@playwright/test'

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
  await page.goto('/')
  const frame = page.frameLocator('iframe').first()
  const cell = frame.getByRole('row').filter({ hasText: 'Fire safety' }).getByRole('button').last()
  const input = frame.getByRole('dialog').getByRole('textbox')
  for (const [text, seconds] of [
    ['08:30', 30600],
    ['09:15', 33300],
    ['27:30', 99000],
  ] as const) {
    if (text === '27:30') await paste(cell, text)
    else {
      await cell.click()
      await input.fill(text)
    }
    await expect(input).toHaveValue(text)
    const request = page.waitForRequest((r) => r.method() === 'PATCH')
    await input.press('Enter')
    expect((await request).postDataJSON().durationSeconds).toBe(seconds)
    await expect(frame.getByRole('dialog')).toHaveCount(0)
    await page.reload()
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
  await expect(page.locator('iframe')).toHaveCount(2)
  await expect(frame.locator('html')).toHaveAttribute('data-duration-loads', '1')
  await cell.focus()
  await page.keyboard.press('ControlOrMeta+c')
  await cell.click()
  await input.fill('00:01')
  await input.press('ControlOrMeta+v')
  await expect(input).toHaveValue('27:30')
  await input.press('Escape')
})

test('localized validation, presets, adjustment, failed save and cancellation preserve the original', async ({
  page,
}) => {
  await page.goto('/')
  const frame = page.frameLocator('iframe').first()
  const cell = frame.getByRole('row').filter({ hasText: 'First aid' }).getByRole('button').last()
  const dialog = frame.getByRole('dialog')
  const input = dialog.getByRole('textbox')
  await cell.click()
  await expect(input).toHaveValue('08:30')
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
  await cell.click()
  await dialog.getByText('10:00').click()
  await dialog.getByText('Annulla').click()
  await page.reload()
  await expect(cell).toHaveText('08:30')
  await expect(
    frame.getByRole('row').filter({ hasText: 'Risk assessment' }).getByRole('button'),
  ).toHaveCount(1)
})

test('both tables identify the final duration as read-only in both languages', async ({ page }) => {
  await page.goto('/')
  const frames = page.frameLocator('iframe')
  for (const [frame, course, value] of [
    [frames.first(), 'Risk assessment', '04:00'],
    [frames.last(), 'Database design', '10:00'],
  ] as const) {
    const row = frame.locator('tbody tr').last()
    await expect(row).toContainText(course)
    const duration = row.getByRole('textbox', { name: 'Duration' })
    await expect(duration).toHaveText(value)
    await expect(duration).toHaveAttribute('aria-readonly', 'true')
    await expect(row.getByText('Read only')).toHaveCount(0)
    await duration.click()
    await expect(frame.getByRole('dialog')).toHaveCount(0)
    await page.getByText('Italiano').click()
    await expect(row.getByRole('textbox', { name: 'Durata' })).toHaveText(value)
    await expect(row.getByText('Sola lettura')).toHaveCount(0)
    await page.getByText('English').click()
  }
})

test('a modified field module stays blocked and leaves the Table read-only', async ({ page }) => {
  await page.route('**/api/widgets/table/*', async (route) => {
    const files = await (await route.fetch()).json()
    await route.fulfill({ json: { ...files, field: `${files.field}\n// changed` } })
  })
  await page.goto('/')
  const frame = page.frameLocator('iframe').first()
  await frame.getByText('Fire safety').click()
  await expect(frame.getByText('Editor unavailable')).toHaveCount(3)
  await expect(page.locator('output').first()).toHaveText('101')
})
