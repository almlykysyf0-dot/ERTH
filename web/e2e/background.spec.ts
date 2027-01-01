import { test, expect, Page } from '@playwright/test'
import path from 'node:path'
const ready = async (p: Page) =>
  await expect(p.locator('.ps-paper canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
async function start(p: Page) {
  await p.goto('/#editor')
  await ready(p)
  const data = await p.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 544
    c.height = 408
    const ctx = c.getContext('2d')!
    const image = new Image()
    image.src = '/media/01-terracotta.png'
    await image.decode()
    ctx.drawImage(image, 0, 0, 544, 408)
    return c.toDataURL().split(',')[1]
  })
  await p
    .getByTestId('open-photo')
    .setInputFiles({ name: 'vessel.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') })
  await expect(p.locator('.ps-name')).toContainText('vessel.png')
  await ready(p)
}
const shot = async (p: Page, name: string) =>
  p.screenshot({
    path: path.resolve('../screenshots', name + '.png'),
    animations: 'disabled',
    style: '.toast{display:none!important}',
  })
const sample = (p: Page) =>
  p
    .locator('.ps-paper canvas')
    .evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(272, 204, 1, 1).data[0])
test('leave the enhancement window, edit, then insert only the submitted snapshot in a new layer', async ({
  page: p,
}) => {
  await start(p)
  const id = (key: string) => p.getByTestId(key)
  await id('tool-pixel').click()
  const light = p.getByRole('slider', { name: 'السطوع', exact: true })
  await light.press('End')
  await ready(p)
  const bright = await sample(p)
  await id('tool-enhance').click()
  await expect(id('sr-method')).not.toContainText(/ESRGAN|Lanczos|Bicubic|Bilinear|Nearest/i)
  await expect(id('sr-run')).toBeEnabled()
  await shot(p, 'enhance-simple')
  await id('sr-run').click()
  await id('sr-background').click()
  await expect(id('sr-banner')).toBeVisible()
  await light.press('Home')
  await ready(p)
  const edited = await sample(p)
  expect(edited).toBeLessThan(bright - 80)
  await shot(p, 'enhance-working')
  await id('sr-return').click()
  await p.keyboard.press('Escape')
  await expect(id('sr-banner')).toContainText('اكتمل تحسين الصورة', { timeout: 60000 })
  await id('sr-return').click()
  await expect(id('sr-apply')).toHaveCount(0)
  await expect(id('sr-insert')).toBeVisible()
  await expect
    .poll(() => p.locator('.sr-after img').evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBe(1088)
  const original = await p.locator('.sr-window>img').evaluate((el: HTMLImageElement) => {
    const c = document.createElement('canvas')
    c.width = 544
    c.height = 408
    const ctx = c.getContext('2d')!
    ctx.drawImage(el, 0, 0)
    return ctx.getImageData(272, 204, 1, 1).data[0]
  })
  expect(original).toBe(bright)
  await id('sr-insert').click()
  await ready(p)
  await expect(p.locator('.ps-layer')).toHaveCount(2)
  expect(await sample(p)).toBeGreaterThan(edited + 60)
  await id('undo').click()
  await ready(p)
  await expect(p.locator('.ps-layer')).toHaveCount(1)
  expect(await sample(p)).toBe(edited)
})
test('continue in another page, reload, review before/after and reopen from notifications', async ({
  page: p,
}) => {
  await start(p)
  const id = (key: string) => p.getByTestId(key)
  await id('tool-enhance').click()
  const sent = p.waitForResponse((r) => r.url().endsWith('/enhance') && r.status() === 200)
  await id('sr-run').click()
  await p.locator('dialog header .icon').click()
  const job = await (await sent).json()
  await p.goto('/#home')
  await expect(id('sr-banner')).toBeVisible()
  await p.reload()
  await expect(id('sr-banner')).toContainText('اكتمل تحسين الصورة', { timeout: 65000 })
  await id('sr-return').click()
  await expect
    .poll(() => p.locator('.sr-window>img').evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBe(544)
  await expect(id('sr-open')).toHaveAttribute('href', new RegExp(job.asset))
  await expect(id('sr-apply')).toHaveCount(0)
  await id('sr-finish').click()
  await expect(id('sr-banner')).toHaveCount(0)
  await p.goto('/#notifications')
  await p.getByRole('button', { name: 'عرض التحسين' }).first().click()
  await expect(id('sr-download')).toBeVisible()
})
test('cancel from progress banner on mobile', async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 845 })
  await start(p)
  const id = (key: string) => p.getByTestId(key)
  await id('tool-enhance').click()
  await id('sr-run').click()
  await p.keyboard.press('Escape')
  await expect(id('sr-stop')).toBeVisible()
  expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  await id('sr-stop').click()
  await expect(id('sr-banner')).toHaveCount(0)
  await id('tool-enhance').click()
  await expect(id('sr-run')).toBeEnabled()
})
test('a lost upload response does not discard a pending cancellation', async ({ page: p }) => {
  await start(p)
  const id = (key: string) => p.getByTestId(key)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await p.route('**/api/photo/*/enhance', async (route) => {
    const reply = await route.fetch()
    expect(reply.ok()).toBeTruthy()
    await gate
    await route.abort('connectionreset')
  })
  const cancelled = p.waitForResponse(
    (r) => r.request().method() === 'DELETE' && r.url().includes('/api/job/'),
  )
  await id('tool-enhance').click()
  await id('sr-run').click()
  await id('sr-background').click()
  await id('sr-stop').click()
  release()
  expect((await (await cancelled).json()).state).toBe('cancelled')
  await expect(id('sr-banner')).toHaveCount(0)
})
