import { test, expect, Page } from '@playwright/test'
import fs from 'node:fs/promises'
import path from 'node:path'
function dims(p: Page) {
  return p.locator('.ps-paper canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])
}
const capture = async (p: Page, title: string) =>
  p.screenshot({
    path: path.resolve('../screenshots', title + '.png'),
    style: '.toast{display:none!important}',
    animations: 'disabled',
  })
async function tiny(p: Page) {
  await p.goto('/#editor')
  const page = p.locator('.ps-paper canvas')
  await expect(page).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  const jpg = await p.evaluate(async () => {
    const image = new Image()
    image.src = '/media/01-terracotta.png'
    await image.decode()
    const c = document.createElement('canvas')
    c.width = 224
    c.height = 168
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, 224, 168)
    ctx.clearRect(0, 0, 12, 12)
    return c.toDataURL().split(',')[1]
  })
  await p
    .getByTestId('open-photo')
    .setInputFiles({ name: 'art.png', mimeType: 'image/png', buffer: Buffer.from(jpg, 'base64') })
  await expect(p.locator('.ps-name')).toContainText('art.png')
  await expect(page).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await expect.poll(() => dims(p)).toEqual([224, 168])
}
test('Real-ESRGAN only on demand, compare and keep a reversible enhanced layer', async ({ page: p }) => {
  const id = (s: string) => p.getByTestId(s)
  let requests = 0
  p.on('request', (r) => {
    if (r.url().endsWith('/enhance')) requests++
  })
  await tiny(p)
  await id('tool-enhance').click()
  await expect(id('sr-run')).toBeEnabled()
  await id('sr-4').click()
  await id('sr-method').selectOption('lanczos')
  await id('sr-method').selectOption('esrgan')
  expect(requests).toBe(0)
  await id('sr-run').click()
  await expect(id('sr-apply')).toBeVisible({ timeout: 30000 })
  expect(requests).toBe(1)
  await expect
    .poll(() =>
      id('sr-compare')
        .locator('.sr-after img')
        .evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight]),
    )
    .toEqual([896, 672])
  await id('sr-compare').locator('input').press('ArrowRight')
  await expect(id('sr-compare').locator('input')).toHaveValue('51')
  await capture(p, 'enhance-compare')
  const download = p.waitForEvent('download')
  await id('sr-download').click()
  expect((await download).suggestedFilename()).toContain('896.png')
  await id('sr-apply').click()
  await expect.poll(() => dims(p)).toEqual([896, 672])
  await id('export').click()
  await id('save-only').click()
  await expect(id('saved-version')).toBeVisible()
  await p.keyboard.press('Escape')
  await id('undo').click()
  await expect.poll(() => dims(p)).toEqual([224, 168])
})
test('direct export, custom proportional resolution, filename, transparency and mobile', async ({
  page: p,
}) => {
  await tiny(p)
  const id = (s: string) => p.getByTestId(s)
  await id('export').click()
  await id('resolution-custom').click()
  await id('resolution-pixels').fill('8192')
  await expect(id('download')).toBeDisabled()
  await id('resolution-pixels').fill('800')
  await expect(id('export-size')).toContainText('800 × 600')
  await id('export-name').fill('تصميم-إرث.png')
  await id('keep-archive').uncheck()
  await id('fmt-jpg').click()
  await id('export-matte').fill('#ad5411')
  await capture(p, 'download-settings')
  await id('fmt-png').click()
  await p.setViewportSize({ width: 375, height: 812 })
  const overflow = () => p.locator('dialog').evaluate((el) => el.scrollWidth - el.clientWidth)
  await expect.poll(overflow).toBeLessThan(2)
  const download = p.waitForEvent('download')
  await id('download').click()
  const result = await download
  expect(result.suggestedFilename()).toBe('تصميم-إرث.png')
  const buf = await fs.readFile(await result.path())
  expect([buf.readUInt32BE(16), buf.readUInt32BE(20)]).toEqual([800, 600])
  await expect(p.locator('dialog')).toHaveCount(0)
  await id('tool-enhance').click()
  await expect.poll(overflow).toBeLessThan(2)
  await id('sr-method').selectOption('bicubic')
  await id('sr-run').click()
  await expect(id('sr-apply')).toBeVisible()
  await capture(p, 'enhance-mobile')
})

test('cancel enhancement mid-stream and preview again with no layer changes', async ({ page: p }) => {
  const id = (s: string) => p.getByTestId(s)
  await p.goto('/#editor')
  await expect(p.locator('.ps-paper canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  const before = await dims(p)
  await id('tool-enhance').click()
  await id('sr-run').click()
  await expect(p.locator('.sr-progress progress')).not.toHaveAttribute('value', '0', { timeout: 30000 })
  await id('sr-cancel').click()
  await expect(id('sr-run')).toBeEnabled()
  await expect(id('sr-apply')).toHaveCount(0)
  await id('sr-method').selectOption('lanczos')
  await id('sr-run').click()
  await expect(id('sr-apply')).toBeVisible({ timeout: 15000 })
  await p.keyboard.press('Escape')
  expect(await dims(p)).toEqual(before)
})
