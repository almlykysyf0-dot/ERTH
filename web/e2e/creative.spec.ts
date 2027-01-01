import { test, expect, type Page } from '@playwright/test'
import path from 'node:path'
const wait = async (p: Page) => {
  await expect(p.locator('.ps-paper canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await p.waitForTimeout(180)
}
const snap = async (p: Page, name: string) => {
  await p.evaluate(() => document.fonts.ready)
  await p.mouse.move(2, 2)
  await p.waitForTimeout(220)
  await p.screenshot({
    path: path.resolve('../screenshots', name + '.png'),
    animations: 'disabled',
    style: '.toast{display:none!important}',
  })
}
const position = async (p: Page) => {
  const b = await p.getByTestId('selection').boundingBox()
  if (!b) throw Error('No bounding box')
  return b
}
const pull = async (p: Page, h: string, dx: number, dy: number) => {
  const handle = p.getByTestId('handle-' + h)
  await expect(handle).toBeVisible()
  const r = (await handle.boundingBox())!
  const x = r.x + r.width / 2,
    y = r.y + r.height / 2
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + dx, y + dy, { steps: 9 })
  await p.mouse.up()
  await p.waitForTimeout(130)
}
const preview = async (p: Page) => {
  await expect(p.locator('.look-list').last()).toHaveAttribute('data-loaded', 'true')
  await p.waitForTimeout(140)
}
const picture = (p: Page) =>
  p
    .locator('.ps-paper canvas')
    .evaluate((el: HTMLCanvasElement) => el.toDataURL('image/webp', 0.6).slice(-360))
test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (e) => console.error('PAGE ERROR', e.message))
  p.on('response', (r) => {
    if (r.status() >= 400) console.error('HTTP', r.status(), r.url().split('?')[0])
  })
  await p.goto('/#editor')
  await wait(p)
})
test('drag corners and sides, undo the whole gesture and rotate an added image', async ({ page: p }) => {
  await p.getByTestId('open-photo').setInputFiles('public/media/stone.webp')
  await expect(p.locator('.ps-name')).toContainText('stone.webp')
  await wait(p)
  await p.getByTestId('add-photo').setInputFiles('public/media/product.webp')
  await expect(p.locator('.ps-layer')).toHaveCount(2)
  await wait(p)
  await p.getByTestId('tool-cut').click()
  await p.locator('.ps-props select').selectOption('auto')
  await wait(p)
  await p.getByTestId('tool-move').click()
  const before = await position(p)
  await pull(p, 'se', -65, -95)
  const shrunk = await position(p)
  expect(shrunk.width).toBeLessThan(before.width - 48)
  expect(shrunk.width / shrunk.height).toBeCloseTo(before.width / before.height, 2)
  expect(shrunk.x).toBeCloseTo(before.x, 0)
  expect(shrunk.y).toBeCloseTo(before.y, 0)
  await p.getByTestId('undo').click()
  expect((await position(p)).width).toBeCloseTo(before.width, 0)
  await pull(p, 'e', 35, 0)
  const wider = await position(p)
  expect(wider.width).toBeGreaterThan(before.width + 23)
  expect(wider.height).toBeCloseTo(before.height, 0)
  await pull(p, 'rotate', 65, 5)
  expect(await p.getByTestId('selection').evaluate((el) => el.style.transform)).not.toContain('rotate(0deg)')
  await snap(p, 'editor-transform')
  await p.getByTestId('undo').click()
  await p.setViewportSize({ width: 390, height: 890 })
  await p.waitForTimeout(150)
  const small = await position(p)
  await pull(p, 'nw', 26, 20)
  expect((await position(p)).width).toBeLessThan(small.width - 12)
  await snap(p, 'editor-resize-phone')
})
test('real product previews, named filter and background, typesetting, save and reload', async ({
  page: p,
}) => {
  const click = (s: string) => p.getByTestId(s).click()
  await click('tool-filter')
  await preview(p)
  const thumbs = await p
    .locator('.look canvas')
    .evaluateAll((els) => els.map((el) => (el as HTMLCanvasElement).toDataURL()))
  expect(new Set(thumbs).size).toBeGreaterThanOrEqual(15)
  await snap(p, 'editor-filters')
  await click('fx-amber')
  await wait(p)
  await click('new-filter')
  await p.getByTestId('preset-name').fill('عطر ذهبي')
  await click('save-preset')
  await expect(p.getByTitle('عطر ذهبي', { exact: true })).toBeVisible()
  await click('fx-gray')
  await wait(p)
  await p.getByTitle('عطر ذهبي', { exact: true }).click()
  await wait(p)
  await expect(p.getByTestId('fx-amber')).toHaveAttribute('aria-pressed', 'true')
  await click('tool-back')
  await click('add-backdrop')
  await p.getByTestId('back-file').setInputFiles('public/media/velvet.webp')
  await p.getByTestId('preset-name').fill('مخمل خاص')
  await click('save-preset')
  await expect(p.getByTitle('مخمل خاص', { exact: true })).toBeVisible()
  await wait(p)
  await click('tool-text')
  await p.locator('.ps-props .primary').click()
  await p.locator('.ps-props input[type=text]').fill('عطر المساء')
  await click('font-reem')
  await wait(p)
  const first = await p.locator('.ps-paper canvas').evaluate((el: HTMLCanvasElement) => el.toDataURL())
  await click('font-amiri')
  await wait(p)
  expect(
    await p.locator('.ps-paper canvas').evaluate((el: HTMLCanvasElement) => el.toDataURL() !== ''),
  ).toBeTruthy()
  const same = await p
    .locator('.ps-paper canvas')
    .evaluate((el: HTMLCanvasElement, prev) => el.toDataURL() === prev, first)
  expect(same).toBe(false)
  await p.keyboard.press('Escape')
  await snap(p, 'editor-type')
  await click('export')
  await click('save-only')
  const url = new URL((await p.getByTestId('saved-version').getAttribute('href'))!, p.url())
  const key = url.pathname.split('/').pop()!,
    version = url.searchParams.get('v')!
  await p.goto('/#editor/' + key + '/' + version)
  await p.reload()
  await wait(p)
  await click('tool-text')
  await expect(p.getByTestId('font-amiri')).toHaveAttribute('aria-pressed', 'true')
  await click('tool-filter')
  await expect(p.getByTitle('عطر ذهبي', { exact: true })).toBeVisible()
  await click('tool-back')
  await expect(p.getByTitle('مخمل خاص', { exact: true })).toHaveAttribute('aria-pressed', 'true')
})
test('restore from the lab, inspect previews and control the before / after slider', async ({ page: p }) => {
  await p.goto('/#lab/image')
  await expect(p.locator('.lab-preview .comparison')).toBeVisible()
  await snap(p, 'editor-restore-start')
  await p.getByRole('button', { name: 'جرّب عيّنة تعليمية' }).click()
  await wait(p)
  await preview(p)
  await expect(p.locator('.ps-name')).toContainText('aged.jpg')
  await expect(p.locator('.recover .look')).toHaveCount(8)
  const before = await picture(p)
  await p.getByTestId('restore-faded').click()
  await wait(p)
  expect(await picture(p)).not.toEqual(before)
  await p.getByTestId('compare-restoration').click()
  await p.getByTestId('restoration-divider').press('ArrowLeft')
  await expect(p.getByTestId('restoration-divider')).toHaveValue('49')
  await snap(p, 'editor-restoration')
  await p.setViewportSize({ width: 390, height: 890 })
  await snap(p, 'editor-restoration-phone')
  for (const width of [320, 360, 390, 768, 834, 1024, 1280, 1440]) {
    await p.setViewportSize({ width, height: 950 })
    await p.waitForTimeout(125)
    expect
      .soft(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'width ' + width)
      .toBeLessThanOrEqual(1)
  }
})
test('SVG output uses paths for ordinary photos and transparent images', async ({ page: p }) => {
  await p.getByTestId('tool-cut').click()
  await p.getByTestId('cut-auto').click()
  await wait(p)
  await p.getByTestId('quick-svg').click()
  await expect(p.getByTestId('svg-preview')).toBeVisible()
  await p.getByTestId('svg-colors').selectOption('8')
  await expect(p.getByTestId('svg-preview')).toBeVisible()
  await snap(p, 'editor-svg')
  await expect(p.getByTestId('download')).toBeInViewport()
  for (const width of [360, 768, 1280]) {
    await p.setViewportSize({ width, height: 880 })
    expect(await p.locator('dialog').evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
  }
  await p.getByTestId('save-only').click()
  const url = await p.getByTestId('saved-version').getAttribute('href')
  const res = await p.request.get(url!)
  expect(res.headers()['content-type']).toContain('image/svg+xml')
  const svg = await res.text()
  expect(svg).toContain('<path')
  expect(svg).not.toMatch(/<image|base64|<script/)
  await p.keyboard.press('Escape')
  await p.getByTestId('open-photo').setInputFiles('public/media/gate.jpg')
  await expect(p.locator('.ps-name')).toContainText('gate.jpg')
  await wait(p)
  await p.getByTestId('export').click()
  await p.getByTestId('fmt-svg').click()
  await p.getByTestId('trace-ink').click()
  await expect(p.getByTestId('svg-preview')).toBeVisible()
  const download = p.waitForEvent('download')
  await p.getByTestId('download').click()
  expect((await download).suggestedFilename()).toMatch(/\.svg$/)
})
