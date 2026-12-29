import { expect, type Page, type Route, test } from '@playwright/test'
import { cell, clickCell } from './grid.js'

function widgets(page: Page) {
  return {
    safety: page.frameLocator('[data-widget=safety] iframe'),
    technical: page.frameLocator('[data-widget=technical] iframe'),
    card: page.frameLocator('[data-widget=card] iframe'),
  }
}

test('the Card initializes empty and uses the field DOM renderer for Safety only', async ({
  page,
}) => {
  const reads: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/fixtures/safety/')) reads.push(request.url())
  })
  await page.addInitScript(() => {
    document.addEventListener('nubbist:training-duration', (event) => {
      const plugin = (event as CustomEvent).detail
      const render = plugin.render
      plugin.render = (element: HTMLElement, context: unknown) => {
        element.dataset.plugin = 'training-duration'
        return render(element, context)
      }
    })
  })
  await page.goto('/?demo')
  const { safety, technical, card } = widgets(page)
  const main = card.locator('main')
  await expect(main).toContainText('Select a course')
  await clickCell(page, technical, 0, 0)
  await expect(page.locator('[data-widget=technical] output')).toHaveText('201')
  expect(reads).toHaveLength(0)
  await clickCell(page, safety, 1, 0)
  await expect(card.getByRole('heading')).toHaveText('First aid')
  await expect(card.locator('dd')).toHaveText(['Feb 8, 2027', 'Ada Rossi', '1,234.56', '08:30'])
  await expect(card.locator('[data-plugin=training-duration]')).toHaveText('08:30')
  await expect(card.locator('button,input,canvas')).toHaveCount(0)
  await clickCell(page, technical, 1, 0)
  await page.getByText('Italiano').click()
  await expect(main).toContainText('Data di inizio')
  await expect(main).toContainText('8 feb 2027')
  await expect(main).toContainText('First aid')
  await clickCell(page, safety, 1, 1)
  await expect(cell(safety, 1, 1)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(main).toContainText('Seleziona un corso')
  expect(reads).toHaveLength(1)
})

test('a late Card receives the current key and rapid changes supersede pending reads', async ({
  page,
}) => {
  function hold(pattern: string) {
    return new Promise<Route>((resolve, reject) => {
      page.route(pattern, resolve, { times: 1 }).catch(reject)
    })
  }
  const manifest = hold('**/api/widgets/card')
  const lookup = hold('**/api/fixtures/safety/101')
  await page.goto('/?demo')
  const { safety, card } = widgets(page)
  await clickCell(page, safety, 0, 0)
  await expect(page.locator('[data-widget=safety] output')).toHaveText('101')
  await (await manifest).continue()
  const pending = await lookup
  const response = await pending.fetch()
  await clickCell(page, safety, 1, 0)
  await expect(card.getByRole('heading')).toHaveText('First aid')
  await pending.fulfill({ response })
  await expect(card.getByRole('heading')).toHaveText('First aid')
  await page.route('**/api/fixtures/safety/103', (r) => r.fulfill({ status: 404 }))
  await clickCell(page, safety, 2, 0)
  await expect(card.locator('main')).toHaveText('Course unavailable.')
  await clickCell(page, safety, 1, 0)
  await expect(card.getByRole('heading')).toHaveText('First aid')
})

test('the 8/4 layout stacks without replacing frames, selection or an open draft', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 940 })
  await page.goto('/?demo')
  const { safety, card } = widgets(page)
  const layout = () =>
    page.locator('[data-widget]').evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, y, width } = node.getBoundingClientRect()
        return { x, y, width }
      }),
    )
  const sessions = () =>
    Promise.all(
      [safety, card, widgets(page).technical].map((frame) =>
        frame.locator('html').getAttribute('data-session'),
      ),
    )
  await clickCell(page, safety, 1, 2, 2)
  const input = safety.getByRole('textbox')
  await input.fill('27:30')
  await expect(card.getByRole('heading')).toHaveText('First aid')
  const ids = await sessions()
  const [left, right, below] = await layout()
  expect(left.y).toBe(right.y)
  expect(left.width).toBeGreaterThan(right.width * 2 - 1)
  expect(below.width).toBeGreaterThan(left.width)
  expect(below.y).toBeGreaterThan(left.y)
  await page.setViewportSize({ width: 390, height: 844 })
  const [first, second, third] = await layout()
  expect(first.width).toBe(second.width)
  expect(second.width).toBe(third.width)
  expect(second.y).toBeGreaterThan(first.y)
  expect(third.y).toBeGreaterThan(second.y)
  await expect(input).toHaveValue('27:30')
  await expect(card.getByRole('heading')).toHaveText('First aid')
  await page.setViewportSize({ width: 1200, height: 940 })
  expect(await sessions()).toEqual(ids)
  await expect(input).toHaveValue('27:30')
  await expect(page.locator('[data-widget=safety] output')).toHaveText('102')
  await input.press('Escape')
})

test('an incorrect Card manifest fails independently of both Tables', async ({ page }) => {
  await page.route('**/api/widgets/card', async (route) => {
    const pkg = await (await route.fetch()).json()
    await route.fulfill({ json: { ...pkg, capabilities: ['updateDuration'] } })
  })
  await page.goto('/?demo')
  await expect(page.locator('[data-widget=card] [role=alert]')).toContainText('Could not load')
  const { safety, technical } = widgets(page)
  await clickCell(page, safety, 0, 0)
  await clickCell(page, technical, 0, 0)
  await expect(page.locator('output')).toHaveText(['101', '201'])
})

test('the Card channel cannot request a different key from its current input', async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener('message', (event) => {
      if (
        event.data?.type !== 'hello' ||
        event.source !==
          document.querySelector<HTMLIFrameElement>('[data-widget=card] iframe')?.contentWindow
      )
        return
      const port = event.ports[0]
      const send = port.postMessage.bind(port)
      port.postMessage = (message) => {
        send(message)
        if (message.type === 'record' && message.key === '102') {
          port.dispatchEvent(
            new MessageEvent('message', {
              data: { v: 0, type: 'queryRecord', key: '101', revision: message.revision },
            }),
          )
        }
      }
    })
  })
  const reads: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/fixtures/safety/')) reads.push(request.url())
  })
  await page.goto('/?demo')
  const { safety, card } = widgets(page)
  await expect(card.locator('main')).toContainText('Select a course')
  await clickCell(page, safety, 1, 0)
  await expect(page.locator('[data-widget=card] [role=alert]')).toContainText('Could not load')
  expect(reads).toHaveLength(0)
  await expect(page.locator('[data-widget=safety] output')).toHaveText('102')
})
