import { test, expect, type Page } from '@playwright/test'
import path from 'node:path'

async function ready(p: Page) {
  await expect(p.locator('.ps-paper canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await p.waitForTimeout(150)
}
test.beforeEach(async ({ page: p }) => {
  await p.goto('/#editor')
  await ready(p)
})
test('smooth updates change the active layer before pointer release', async ({ page: p }) => {
  const id = (key: string) => p.getByTestId(key)
  await id('tool-filter').click()
  const slider = p.getByRole('slider', { name: /تنعيم مع حفظ الحواف/ })
  await slider.scrollIntoViewIfNeeded()
  await ready(p)
  const paper = p.locator('.ps-paper canvas')
  const pixels = () => paper.evaluate((c: HTMLCanvasElement) => c.toDataURL('image/webp', 0.86).length)
  const before = await pixels()
  const box = (await slider.boundingBox())!
  let calls = 0
  p.on('request', (r) => {
    if (r.url().includes('/render')) calls++
  })
  await p.mouse.move(box.x + 9, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2, { steps: 5 })
  await expect(paper).toHaveAttribute('data-live', 'true', { timeout: 2500 })
  await expect.poll(pixels).not.toBe(before)
  await expect(id('export')).toBeDisabled()
  expect(calls).toBe(0)
  await p.mouse.up()
  await ready(p)
  await expect(paper).toHaveAttribute('data-live', 'false')
  expect(calls).toBeGreaterThan(0)
})
test('multi-photo grid, frame adjustment, quick text and full workspace', async ({ page: p }) => {
  const id = (key: string) => p.getByTestId(key)
  await id('tool-frames').click()
  await id('frames-3').click()
  await id('frame-file').setInputFiles([
    'public/media/aged.jpg',
    'public/media/gate.jpg',
    'public/media/stone.webp',
  ])
  await expect(p.locator('.ps-layer')).toHaveCount(4)
  await ready(p)
  await expect(id('inline-adjust')).toBeVisible()
  if ((await id('inline-adjust').getAttribute('aria-pressed')) !== 'true') await id('inline-adjust').click()
  const box = (await id('handle-se').boundingBox())!
  await p.mouse.move(box.x + 4, box.y + 4)
  await p.mouse.down()
  await p.mouse.move(box.x + 40, box.y + 32, { steps: 5 })
  await p.mouse.up()
  await id('desk-focus').click()
  await p.screenshot({ path: path.resolve('../screenshots/desk-grid.png') })
  await id('desk-focus').click()
  await id('tool-text').click()
  await p.locator('.ps-props .primary').click()
  await ready(p)
  await id('edit-selected-text').click()
  await id('edit-text').fill('من ذاكرة المدينة')
  await id('edit-text').press('Enter')
  await expect(p.locator('.ps-layer.chosen')).toContainText('من ذاكرة المدينة')
  await p.screenshot({ path: path.resolve('../screenshots/desk-text.png') })
})
test('advanced cutout and actual 3840 x 2160 PNG bytes', async ({ page: p }) => {
  const id = (key: string) => p.getByTestId(key)
  await id('tool-cut').click()
  await id('cut-pro').click()
  await ready(p)
  await id('board-size').click()
  await id('board-1920-1080').click()
  await id('board-fit').selectOption('cover')
  await id('resize-board').click()
  await ready(p)
  await id('export').click()
  await id('resolution-4k').click()
  await expect(id('export-size')).toContainText('3840 × 2160')
  await id('save-only').click()
  await expect(id('saved-version')).toBeVisible({ timeout: 45000 })
  const out = await p.request.get((await id('saved-version').getAttribute('href'))!)
  const bytes = await out.body()
  expect(bytes.toString('ascii', 1, 4)).toBe('PNG')
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([3840, 2160])
})
