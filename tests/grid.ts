import { expect, type FrameLocator, type Page } from '@playwright/test'

// Glide's accessibility cells are canvas descendants. Hit the painted surface
// with real pointer events, and assert state through the accessibility tree.
export function cell(frame: FrameLocator, row: number, column: number) {
  return frame.locator(
    `[role=row][aria-rowindex="${row + 2}"] [role=gridcell][aria-colindex="${column + 1}"]`,
  )
}

export async function point(frame: FrameLocator, x: number, y: number) {
  const canvas = frame.locator('canvas[tabindex]')
  await expect(canvas).toBeVisible()
  await canvas.scrollIntoViewIfNeeded()
  const bounds = await canvas.boundingBox()
  if (!bounds) throw new Error('Missing grid surface')
  return { x: bounds.x + x, y: bounds.y + y }
}

export async function clickCell(
  page: Page,
  frame: FrameLocator,
  row: number,
  column: number,
  clicks = 1,
) {
  const at = await point(frame, [90, 205, 340, 440][column], 64 + 48 * row)
  await page.mouse.click(at.x, at.y, { clickCount: clicks })
}
