import { expect, test } from '@playwright/test'
import { cell, clickCell, point } from './grid.js'

test('row markers, column resizing and keyboard navigation preserve the record identity', async ({
  page,
}) => {
  await page.goto('/?demo')
  const frame = page.frameLocator('[data-widget=safety] iframe')
  const key = page.locator('[data-widget=safety] output')
  const marker = await point(frame, 18, 112)
  await page.mouse.click(marker.x, marker.y)
  await expect(key).toHaveText('102')
  const row = frame.locator('[role=row][aria-rowindex="3"]')
  await expect(row).toHaveAttribute('aria-selected', 'true')
  const edge = await point(frame, 174, 20)
  await page.mouse.move(edge.x, edge.y)
  await page.mouse.down()
  await page.mouse.move(edge.x + 52, edge.y, { steps: 10 })
  await page.mouse.up()
  await page.getByText('Italiano').click()
  // The old employee column center is now inside the resized course column.
  await clickCell(page, frame, 1, 1)
  await expect(cell(frame, 1, 0)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(key).toHaveText('103')
  await page.keyboard.press('ArrowRight')
  await expect(cell(frame, 2, 1)).toBeFocused()
})

test('virtualizes a bounded 1000-record fixture and keeps selection while scrolling', async ({
  page,
  context,
}) => {
  const cdp = await context.newCDPSession(page)
  const heap = async () =>
    Math.round(((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576) * 10) / 10
  // Only the test substitutes the read response. The SQLite route still returns at most ten.
  await page.route('**/api/fixtures/safety', (route) =>
    route.fulfill({
      json: Array.from({ length: 1000 }, (_, i) => ({
        key: String(i + 1001),
        sample: 1234.56,
        title: `Course ${i + 1}`,
        startsOn: '2027-01-12',
        employee: 'Ada Rossi',
        durationSeconds: 28800,
        canEdit: false,
      })),
    }),
  )
  await page.addInitScript(() => {
    const drawn = new Set<string>()
    const paint = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      paint.apply(this, args)
      if (/^Course \d+$/.test(args[0])) {
        drawn.add(args[0])
        document.documentElement.dataset.drawn = String(drawn.size)
        if (args[0] === 'Course 1000') document.documentElement.dataset.bottom = 'true'
      }
      if (args[0] === 'Course 1' && !document.documentElement.dataset.firstPaint) {
        document.documentElement.dataset.firstPaint = String(
          performance.timeOrigin + performance.now(),
        )
      }
    }
  })
  await page.goto('/?demo')
  const frame = page.frameLocator('[data-widget=safety] iframe')
  const key = page.locator('[data-widget=safety] output')
  await expect(cell(frame, 0, 0)).toHaveText('Course 1')
  const start = await page.evaluate(() => performance.timeOrigin)
  const firstPaint = Number(await frame.locator('html').getAttribute('data-first-paint'))
  expect(firstPaint).toBeGreaterThan(start)
  expect(Number(await frame.locator('html').getAttribute('data-drawn'))).toBeLessThan(15)
  const heapBefore = await heap()
  await clickCell(page, frame, 1, 0)
  await expect(key).toHaveText('1002')
  const scroller = frame.locator('.dvn-scroller')
  const intervals = await scroller.evaluate(async (element) => {
    const times: number[] = []
    const bottom = element.scrollHeight - element.clientHeight
    for (let i = 0; i <= 60; i++) {
      times.push(await new Promise<number>((resolve) => requestAnimationFrame(resolve)))
      element.scrollTop = (bottom * i) / 60
    }
    return times
      .slice(1)
      .map((t, i) => Math.round(t - times[i]))
      .sort((a, b) => a - b)
  })
  await expect(cell(frame, 999, 0)).toHaveText('Course 1000')
  await expect(cell(frame, 0, 0)).toHaveCount(0)
  await expect(frame.locator('html')).toHaveAttribute('data-bottom', 'true')
  const rendered = await frame.locator('[role=row]').count()
  expect(rendered).toBeLessThan(15)
  await expect(key).toHaveText('1002')
  console.log({
    navigationToFirstTextMs: Math.round(firstPaint - start),
    frameMedianMs: intervals[30],
    frameP95Ms: intervals[56],
    heapBeforeMiB: heapBefore,
    heapAfterMiB: await heap(),
    rendered,
  })
  await scroller.evaluate((element) => {
    element.scrollTop = 0
  })
  await expect(cell(frame, 1, 0)).toHaveAttribute('aria-selected', 'true')
  await expect(key).toHaveText('1002')
})
