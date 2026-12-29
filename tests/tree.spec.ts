import { expect, type Page, test } from '@playwright/test'
import { cell, point } from './grid.js'

async function openTree(page: Page) {
  await page.goto('/?demo')
  await page.getByRole('button', { name: 'Organizational structure' }).click()
  return {
    tree: page.frameLocator('[data-widget=units] iframe'),
    card: page.frameLocator('[data-widget=unitCard] iframe'),
  }
}

test('disclosures and toolbar use a single complete result, independently of Table', async ({
  page,
}) => {
  const reads: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/fixtures/units')) reads.push(req.url())
  })
  await page.route('**/api/widgets/table**', (route) => route.abort())
  const { tree, card } = await openTree(page)
  await expect(page.locator('[data-widget=units] iframe')).toHaveCount(1)
  await expect(page.locator('[data-widget=units] iframe')).toHaveAttribute(
    'sandbox',
    'allow-scripts',
  )
  await expect(
    tree.locator('body').evaluate((body) => {
      try {
        return !!body.ownerDocument.defaultView?.parent.document
      } catch {
        return false
      }
    }),
  ).resolves.toBe(false)
  await expect(cell(tree, 2, 0)).toHaveText('Genova')
  await expect(cell(tree, 3, 0)).toHaveText('Savona')
  const arrow = await point(tree, 82, 160)
  await page.mouse.click(arrow.x, arrow.y)
  for (const [i, name] of ['Centrale', 'Bolzaneto', 'Multedo'].entries())
    await expect(cell(tree, 3 + i, 0)).toHaveText(name)
  await tree.getByRole('button', { name: 'Collapse all' }).click()
  await expect(cell(tree, 1, 0)).toHaveCount(0)
  await tree.getByRole('button', { name: 'Expand all' }).click()
  await expect(cell(tree, 3, 0)).toHaveText('Centrale')
  await expect(card.locator('main')).toContainText('Select a unit')
  expect(reads).toHaveLength(1)
})

test('keyboard expansion, collapse and selection drive the Unit Card and survive flat mode', async ({
  page,
}) => {
  const { tree, card } = await openTree(page)
  const genova = await point(tree, 130, 160)
  await page.mouse.click(genova.x, genova.y)
  await expect(cell(tree, 2, 0)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(cell(tree, 3, 0)).toHaveText('Centrale')
  await expect(tree.getByRole('status')).toContainText('expanded')
  await page.keyboard.press('ArrowLeft')
  await expect(cell(tree, 3, 0)).toHaveText('Savona')
  await page.keyboard.press('Enter')
  await expect(cell(tree, 3, 0)).toHaveText('Centrale')
  await page.keyboard.press('ArrowDown')
  await expect(card.getByRole('heading')).toHaveText('Centrale')
  await expect(card.locator('dd').first()).toHaveText('Station')
  await tree.getByRole('button', { name: 'Flat' }).click()
  await expect(cell(tree, 3, 0)).toHaveAttribute('aria-selected', 'true')
  await page.getByText('Italiano').click()
  await expect(card.locator('main')).toContainText('Personale')
  await tree.getByRole('button', { name: 'Albero' }).click()
  await expect(cell(tree, 3, 0)).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('[data-widget=units] output')).toHaveText('4')
  await tree.getByRole('button', { name: 'Comprimi tutto' }).click()
  await expect(card.locator('main')).toContainText('Seleziona')
})

test('staff edits in Flat persist and reveal the selected station in Tree', async ({ page }) => {
  const { tree, card } = await openTree(page)
  await tree.getByRole('button', { name: 'Flat' }).click()
  const staff = await point(tree, 500, 208)
  await page.mouse.dblclick(staff.x, staff.y)
  const input = tree.getByRole('textbox', { name: 'Staff' })
  await expect(input).toHaveValue('35')
  await input.fill('-1')
  await input.press('Enter')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await input.fill('41')
  const patch = page.waitForRequest((r) => r.method() === 'PATCH')
  await input.press('Enter')
  expect((await patch).postDataJSON()).toEqual({ key: '4', expectedStaff: 35, staff: 41 })
  await expect(cell(tree, 3, 2)).toBeFocused()
  await expect(card.locator('dd').last()).toHaveText('41')
  await tree.getByRole('button', { name: 'Tree' }).click()
  await expect(cell(tree, 3, 0)).toHaveText('Centrale')
  await expect(cell(tree, 3, 2)).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Training' }).click()
  await expect(page.locator('[data-widget=units]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Organizational structure' }).click()
  await tree.getByRole('button', { name: 'Expand all' }).click()
  await expect(cell(tree, 3, 2)).toHaveText('41')
})

test('an incomplete result never becomes a partial tree', async ({ page }) => {
  await page.route('**/api/fixtures/units', async (route) => {
    const data = await (await route.fetch()).json()
    await route.fulfill({ json: { ...data, complete: false } })
  })
  const { tree } = await openTree(page)
  await expect(tree.getByRole('alert')).toContainText('100')
  await expect(tree.locator('canvas')).toHaveCount(0)
  await page.getByText('Italiano').click()
  await expect(tree.getByRole('alert')).toContainText('massimo')
})

test('staff clipboard drafts survive localization, failed saves and cancellation', async ({
  page,
}) => {
  await page.route('**/api/fixtures/units', (route) =>
    route.request().method() === 'PATCH' ? route.fulfill({ status: 409 }) : route.continue(),
  )
  const { tree, card } = await openTree(page)
  const source = await point(tree, 500, 64)
  await page.mouse.click(source.x, source.y)
  await expect(cell(tree, 0, 2)).toBeFocused()
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ArrowDown')
  await expect(cell(tree, 1, 2)).toBeFocused()
  await page.keyboard.press('ControlOrMeta+v')
  const input = tree.getByRole('textbox')
  await expect(input).toHaveValue('120')
  await page.getByText('Italiano').click()
  await expect(input).toHaveValue('120')
  await tree.getByRole('button', { name: 'Salva' }).click()
  await expect(tree.getByRole('dialog')).toContainText('Salvataggio non confermato')
  await input.press('Escape')
  await expect(cell(tree, 1, 2)).toBeFocused()
  await expect(cell(tree, 1, 2)).toHaveText('40')
  await expect(card.locator('dd').last()).toHaveText('40')
})
