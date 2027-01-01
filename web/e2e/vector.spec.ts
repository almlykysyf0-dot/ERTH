import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

async function openSVG(page: Page) {
  await page.goto('/#editor')
  await expect(page.locator('.ps-paper canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await page.getByTestId('quick-svg').click()
  await expect(page.getByTestId('trace-realistic')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('svg-preview')).toBeVisible({ timeout: 30000 })
}

test('SVG photo proof matches the archive, with real colour shapes and texture', async ({ page }) => {
  await openSVG(page)
  const preview = page.getByTestId('svg-preview')
  const proof = await preview.evaluate(async (image: HTMLImageElement) => {
    const blob = await (await fetch(image.src)).blob()
    const data = await blob.text()
    const doc = new DOMParser().parseFromString(data, 'image/svg+xml')
    const root = doc.documentElement
    const canvas = document.createElement('canvas')
    const original = document.querySelector<HTMLCanvasElement>('.ps-paper canvas')!
    canvas.width = original.width
    canvas.height = original.height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(image, 0, 0)
    const actual = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    ctx.drawImage(original, 0, 0)
    const source = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let error = 0
    for (let k = 0; k < actual.length; k += 4) {
      for (let c = 0; c < 3; c++) error += Math.abs(actual[k + c] - source[k + c])
    }
    return {
      meanError: error / ((actual.length / 4) * 3),
      width: image.naturalWidth,
      sourceWidth: canvas.width,
      embedded: !!doc.querySelector('image,script,foreignObject,parsererror'),
      layered: !!doc.getElementById('shapes') && !!doc.getElementById('texture'),
      paths: Number(root.getAttribute('data-paths')),
      digest: Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())),
      ).join(','),
    }
  })
  expect(proof.meanError).toBeLessThan(4)
  expect(proof.width).toEqual(proof.sourceWidth)
  expect(proof.embedded).toBe(false)
  expect(proof.layered).toBe(true)
  expect(proof.paths).toBeGreaterThan(96)
  await page.getByTestId('svg-compare').click()
  const divider = page.getByTestId('svg-divider')
  await expect(divider).toBeVisible()
  await divider.press('ArrowRight')
  await expect(divider).toHaveAttribute('aria-valuenow', '53')
  await page.getByTestId('svg-actual').click()
  await expect(page.getByTestId('svg-actual')).toHaveText('100%')
  await page.getByTestId('svg-bg-black').click()
  await page.mouse.move(4, 4)
  await page.waitForTimeout(250)
  await page.screenshot({
    path: path.resolve('../screenshots/editor-svg-compare.png'),
    animations: 'disabled',
  })
  const stage = page.getByTestId('svg-stage')
  const rect = (await stage.boundingBox())!
  const start = (await preview.boundingBox())!.x
  await page.mouse.move(rect.x + 44, rect.y + 50)
  await page.mouse.down()
  await page.mouse.move(rect.x + 94, rect.y + 40, { steps: 5 })
  await page.mouse.up()
  expect((await preview.boundingBox())!.x).toBeGreaterThan(start + 20)
  await page.getByTestId('svg-fit').click()
  await page.getByTestId('save-only').click()
  const href = await page.getByTestId('saved-version').getAttribute('href', { timeout: 30000 })
  const digest = await page.evaluate(
    async (url) =>
      Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', await (await fetch(url!)).arrayBuffer())),
      ).join(','),
    href,
  )
  expect(digest).toEqual(proof.digest)
})

test('SVG controls work on mobile and stale previews cannot be saved', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 834 })
  await openSVG(page)
  const panel = page.locator('dialog')
  expect(await panel.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
  await page.getByTestId('svg-texture').click()
  await expect(page.getByTestId('svg-colors')).toBeDisabled()
  await expect(page.getByTestId('download')).toBeDisabled()
  await page.getByTestId('trace-color').click()
  await page.getByTestId('svg-colors').selectOption('16')
  await page.getByTestId('svg-gradients').click()
  await expect(page.getByTestId('svg-preview')).toBeVisible({ timeout: 30000 })
  const flags = await page.getByTestId('svg-preview').evaluate(async (img: HTMLImageElement) => {
    const svg = await (await fetch(img.src)).text()
    return [
      svg.includes('Gradient'),
      svg.includes('id="texture"'),
      svg.includes('<image'),
      svg.includes('<path'),
    ]
  })
  expect(flags).toEqual([false, false, false, true])
  await page.getByTestId('svg-original').click()
  await expect(page.getByTestId('svg-preview')).toHaveCount(0)
  await page.getByTestId('svg-compare').click()
  await expect(page.getByTestId('svg-divider')).toBeVisible()
  await page.getByTestId('svg-reset').click()
  await expect(page.getByTestId('svg-colors')).toHaveValue('512')
  await expect(page.getByTestId('download')).toBeEnabled({ timeout: 30000 })
})
