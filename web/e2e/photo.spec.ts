import { test, expect, Page } from '@playwright/test'
import path from 'node:path'
const ready = async (p: Page) => {
  await expect(p.locator('.ps-paper canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await p.waitForTimeout(200)
}
const snap = async (p: Page, name: string) => {
  await ready(p)
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({
    path: path.resolve('../screenshots', name + '.png'),
    animations: 'disabled',
    style: '.toast {display:none!important}',
  })
}
const at = (p: Page, x = 0, y = 0) =>
  p
    .locator('.ps-paper canvas')
    .evaluate(
      (el: HTMLCanvasElement, [x, y]) => [
        ...el.getContext('2d')!.getImageData(Math.floor(el.width * x), Math.floor(el.height * y), 1, 1).data,
      ],
      [x, y],
    )
const dimensions = (p: Page) =>
  p.locator('.ps-paper canvas').evaluate((el: HTMLCanvasElement) => [el.width, el.height])
const drag = async (p: Page, x: number, y: number, a: number, b: number) => {
  const box = (await p.locator('.ps-paper canvas').boundingBox())!
  await p.mouse.move(box.x + x * box.width, box.y + y * box.height)
  await p.mouse.down()
  await p.mouse.move(box.x + a * box.width, box.y + b * box.height, { steps: 10 })
  await p.mouse.up()
}
test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (e) => console.error('PAGE ERROR', e.message))
  p.on('response', (r) => {
    if (r.status() >= 400) console.error('HTTP', r.status(), r.url().split('?')[0])
  })
  await p.goto('/#editor')
  await ready(p)
})
test('product background library, alpha mask, drawing and export, restore saved layers', async ({
  page: p,
}) => {
  const click = (k: string) => p.getByTestId(k).click()
  await snap(p, 'editor-dark')
  const scene = await at(p)
  expect(scene[3]).toBe(255)
  await click('back-velvet')
  await ready(p)
  expect(await at(p)).not.toEqual(scene)
  for (const width of [320, 390, 768, 840, 1024, 1440, 1920, 2560]) {
    await p.setViewportSize({ width, height: width < 600 ? 884 : 955 })
    await p.waitForTimeout(160)
    expect
      .soft(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'page ' + width)
      .toBeLessThanOrEqual(1)
    if (width === 390) await snap(p, 'editor-mobile')
  }
  await p.setViewportSize({ width: 1440, height: 955 })
  await click('reset')
  await ready(p)
  expect((await at(p))[3]).toBe(255)
  await click('tool-cut')
  await click('cut-auto')
  await ready(p)
  expect((await at(p))[3]).toBe(0)
  expect((await at(p, 0.5, 0.5))[3]).toBe(255)
  await snap(p, 'editor-cutout')
  await drag(p, 0.45, 0.5, 0.55, 0.5)
  expect((await at(p, 0.5, 0.5))[3]).toBe(0)
  await p.keyboard.press('Control+z')
  expect((await at(p, 0.5, 0.5))[3]).toBe(255)
  await click('tool-draw')
  await p.locator('.ps-props .btn').first().click()
  await drag(p, 0.25, 0.5, 0.7, 0.5)
  expect((await at(p, 0.5, 0.5))[0]).toBeGreaterThan(190)
  await expect(p.locator('.ps-layer')).toHaveCount(2)
  await click('tool-text')
  await p.locator('.ps-props .primary').click()
  await p.locator('.ps-props input[type=text]').fill('إرث')
  await click('export')
  const download = p.waitForEvent('download')
  await click('download')
  const output = await download
  expect(await output.failure()).toBeNull()
  expect(output.suggestedFilename()).toMatch(/\.png$/)
  const href = await p.getByTestId('saved-version').getAttribute('href')
  const target = new URL(href!, p.url())
  await p.goto('/#editor/' + target.pathname.split('/').pop() + '/' + target.searchParams.get('v'))
  await ready(p)
  await expect(p.locator('.ps-layer')).toHaveCount(3)
  expect((await at(p, 0.5, 0.5))[0]).toBeGreaterThan(190)
  expect((await at(p))[3]).toBe(0)
})
test('upload two photos, blend, transform, crop, resize, pixel, filters and JPEG export', async ({
  page: p,
}) => {
  const click = (k: string) => p.getByTestId(k).click()
  await p.getByTestId('open-photo').setInputFiles('public/media/gate.jpg')
  await expect(p.locator('.ps-name')).toContainText('gate.jpg')
  await ready(p)
  await p.getByTestId('add-photo').setInputFiles('public/media/sanaa.webp')
  await expect(p.locator('.ps-layer')).toHaveCount(2)
  await ready(p)
  const old = await at(p, 0.5, 0.5)
  await p.getByTestId('blend').selectOption('multiply')
  expect(await at(p, 0.5, 0.5)).not.toEqual(old)
  await drag(p, 0.4, 0.5, 0.52, 0.54)
  await p.getByRole('button', { name: 'قلب أفقي' }).click()
  await p.locator('.tools .icon').click()
  await p.locator('.tools .lang').click()
  await snap(p, 'editor-blend-light')
  const [w, h] = await dimensions(p)
  await click('tool-crop')
  await click('rotate')
  expect(await dimensions(p)).toEqual([h, w])
  await drag(p, 0.08, 0.12, 0.9, 0.85)
  await click('crop')
  const [w2, h2] = await dimensions(p)
  expect(w2).toBeLessThan(h)
  expect(h2).toBeLessThan(w)
  await click('tool-crop')
  await p.getByTestId('width').fill('412')
  await click('resize')
  expect((await dimensions(p))[0]).toBe(412)
  await click('tool-pixel')
  const color = await at(p, 0.5, 0.5)
  await p.getByRole('slider', { name: 'Brightness', exact: true }).press('End')
  await ready(p)
  expect(await at(p, 0.5, 0.5)).not.toEqual(color)
  await click('tool-filter')
  await click('fx-edges')
  await ready(p)
  await p.getByRole('slider', { name: 'Sharpen', exact: true }).press('End')
  await ready(p)
  await click('export')
  await click('fmt-jpg')
  await click('save-only')
  const saved = p.getByTestId('saved-version')
  await expect(saved).toBeVisible()
  const url = await saved.getAttribute('href')
  const result = await p.request.get(url!)
  expect(result.ok()).toBeTruthy()
  expect((await result.body()).subarray(0, 2).toString('hex')).toBe('ffd8')
})
test('recover a pending filter after a network interruption', async ({ page: p, context }) => {
  const source = await at(p, 0.5, 0.5)
  await p.getByTestId('tool-filter').click()
  await context.setOffline(true)
  try {
    await expect(p.locator('.offline')).toBeVisible()
    await p.getByTestId('fx-gray').click()
    await expect(p.locator('.ps-message.problem')).toBeVisible()
    await expect(p.getByTestId('export')).toBeDisabled()
  } finally {
    await context.setOffline(false)
  }
  await expect(p.locator('.offline')).not.toBeVisible()
  await p.locator('.ps-message.problem button').first().click()
  await ready(p)
  expect(await at(p, 0.5, 0.5)).not.toEqual(source)
})
