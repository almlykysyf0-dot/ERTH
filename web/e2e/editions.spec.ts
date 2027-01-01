import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
const capture = async (p: Page, name: string) => {
  await p.mouse.move(1, 1)
  await p.waitForTimeout(350)
  await p.screenshot({
    path: '../screenshots/' + name + '.png',
    animations: 'disabled',
    style: '.toast {display:none!important}',
  })
}
async function wait(p: Page) {
  await expect(p.locator('.ps-paper canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await p.waitForTimeout(200)
}
test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (e) => console.error('Page error', e.message))
  p.on('response', (r) => {
    if (r.status() >= 400) console.error('Request', r.status(), r.url().split('?')[0])
  })
})
async function art(p: Page, name: string, mode: string) {
  const base = await p.evaluate(async (mode) => {
    const c = document.createElement('canvas')
    c.width = 800
    c.height = 500
    const x = c.getContext('2d')!
    x.fillStyle = 'white'
    x.fillRect(0, 0, 800, 500)
    if (mode === 'read') {
      x.fillStyle = '#13232d'
      x.font = 'bold 66px Arial'
      x.fillText('ERTH STUDIO', 120, 125)
      x.font = 'bold 58px Arial'
      x.fillText('DIGITAL ART', 120, 255)
      x.fillText('ترميم الصور', 120, 375)
    } else if (mode === 'objects') {
      x.fillStyle = '#ca2940'
      x.fillRect(90, 100, 215, 315)
      x.fillStyle = '#165f73'
      x.fillRect(495, 100, 215, 315)
    } else if (mode.startsWith('pair')) {
      let seed = 143
      const data = x.getImageData(0, 0, 800, 500)
      for (let y = 0; y < 500; y++)
        for (let a = 0; a < 800; a++) {
          seed = (seed * 16807) % 2147483647
          const value = seed % 255,
            shift = mode === 'pair2' ? (y > 200 ? 18 : 9) : 0
          data.data.set([value, value, value, 255], (y * 800 + ((a - shift + 800) % 800)) * 4)
        }
      x.putImageData(data, 0, 0)
    } else {
      const w = Number(mode) % 2 ? 94 : 153
      const g = x.createLinearGradient(400 - w, 0, 400 + w, 0)
      g.addColorStop(0, '#10392e')
      g.addColorStop(0.46, '#4f967a')
      g.addColorStop(1, '#164335')
      x.fillStyle = g
      x.beginPath()
      x.ellipse(400, 292, w, 174, 0, 0, Math.PI * 2)
      x.fill()
      x.fillRect(400 - w * 0.39, 45, w * 0.78, 145)
      x.fillStyle = '#bd8d4f'
      x.fillRect(400 - w * 0.46, 39, w * 0.92, 22)
      x.fillRect(400 - w * 0.39, 90, w * 0.78, 10)
      x.fillStyle = ['#c99e56', '#a8d1ad', '#e5c486', '#e4cfa6'][Number(mode)]
      for (let i = -1; i <= 1; i++) {
        x.beginPath()
        x.moveTo(400 + i * w * 0.5, 234)
        x.lineTo(400 + (i * 0.5 + 0.2) * w, 298)
        x.lineTo(400 + i * w * 0.5, 362)
        x.lineTo(400 + (i * 0.5 - 0.2) * w, 298)
        x.fill()
      }
    }
    return c.toDataURL().split(',')[1]
  }, mode)
  return { name: name + '.png', mimeType: 'image/png', buffer: Buffer.from(base, 'base64') }
}
async function start(p: Page, type: string) {
  await p.goto('/#editor')
  await wait(p)
  await p.getByTestId('open-photo').setInputFiles(await art(p, type, type))
  await expect(p.locator('.ps-name')).toContainText(type + '.png')
  await wait(p)
}
test('edit a label directly, load a local font, save, and reopen', async ({ page: p }) => {
  await start(p, 'objects')
  await p.getByTestId('tool-text').click()
  await p.locator('.ps-props .primary').click()
  await wait(p)
  const r = (await p.getByTestId('selection').boundingBox())!
  await p.mouse.dblclick(r.x + r.width / 2, r.y + r.height / 2)
  await p.getByTestId('edit-text').fill('صور إرث')
  await p.getByTestId('edit-text').press('Enter')
  await expect(p.locator('.ps-layer.chosen')).toContainText('صور إرث')
  await p
    .getByTestId('font-file')
    .setInputFiles('node_modules/@fontsource/cairo/files/cairo-arabic-400-normal.woff2')
  const font = p.locator('[data-testid^=font-custom_]').first()
  await font.click()
  await wait(p)
  await p.getByTestId('export').click()
  await p.getByTestId('save-only').click()
  const u = new URL((await p.getByTestId('saved-version').getAttribute('href'))!, p.url())
  await p.goto('/#editor/' + u.pathname.split('/').pop() + '/' + u.searchParams.get('v'))
  await p.reload()
  await wait(p)
  await p.getByTestId('tool-text').click()
  await expect(font).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.ps-layer.chosen')).toContainText('صور إرث')
})
test('drop inside phone, recolor, pan and export, then adjust background', async ({ page: p }) => {
  await p.goto('/#editor')
  await wait(p)
  await p.getByTestId('tool-back').click()
  await p.getByTestId('edit-back').click()
  await p.getByTestId('handle-se').press('ArrowLeft')
  await p.getByTestId('fit-contain').click()
  await p.getByTestId('edit-back').click()
  await p.getByTestId('tool-frames').click()
  await p.getByTestId('frame-phone').click()
  await p.getByTestId('empty-frame').click()
  const dt = await p.evaluateHandle(async () => {
    const dt = new DataTransfer()
    const raw = await (await fetch('/media/aged.jpg')).blob()
    dt.items.add(new File([raw], 'old.jpg', { type: 'image/jpeg' }))
    return dt
  })
  const b = (await p.locator('.ps-paper canvas').boundingBox())!
  await p
    .locator('.ps-paper canvas')
    .dispatchEvent('drop', { dataTransfer: dt, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 })
  await expect(p.locator('.ps-layer.chosen')).toContainText('old.jpg')
  await wait(p)
  await p.getByTestId('pan-inside').click()
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await p.mouse.down()
  await p.mouse.move(b.x + b.width / 2 - 42, b.y + b.height / 2)
  await p.mouse.up()
  await p.locator('.ps-props input[type=color]').fill('#e2ad5e')
  await p.getByTestId('pan-inside').click()
  await capture(p, 'editor-frames')
  await p.getByTestId('export').click()
  const saving = p.waitForResponse((r) => r.url().endsWith('/save'))
  await p.getByTestId('save-only').click()
  const output = await (await saving).json()
  const design = output.report.design
  expect(design.backFit).toBe('contain')
  expect(design.layers.at(-1).mask).toBe('phone')
  expect(design.layers.at(-1).panX).toBeLessThan(0)
  await expect(p.getByTestId('saved-version')).toBeVisible()
})
test('extract a clicked shape and remove it with inpainting', async ({ page: p }) => {
  await start(p, 'objects')
  const c = p.locator('.ps-paper canvas')
  const b = (await c.boundingBox())!
  const point = { x: b.width * 0.24, y: b.height * 0.48 }
  await p.getByTestId('tool-cut').click()
  await p.getByTestId('pick-object').click()
  await c.click({ position: point })
  await expect(p.locator('.ps-layer')).toHaveCount(2)
  await wait(p)
  const pixel = (x: number) =>
    c.evaluate(
      (el: HTMLCanvasElement, x) => Array.from(el.getContext('2d')!.getImageData(x, 200, 1, 1).data),
      x,
    )
  expect((await pixel(150))[3]).toBe(255)
  expect((await pixel(600))[3]).toBe(0)
  await p.getByTestId('undo').click()
  await wait(p)
  await p.getByTestId('remove-object').click()
  const result = p.waitForResponse((r) => r.url().endsWith('/render'))
  await c.click({ position: point })
  await result
  await p.waitForTimeout(300)
  await wait(p)
  expect((await pixel(150))[1]).toBeGreaterThan(212)
})
test('analyse and compare, then extract OCR locations and copy', async ({ page: p, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await start(p, 'read')
  await p.getByTestId('tool-restore').click()
  for (const kind of ['old', 'document']) {
    await p.getByTestId('auto-' + kind).click()
    await expect(p.getByTestId('restoration-divider')).toBeVisible()
    await wait(p)
    await p.getByTestId('compare-restoration').click()
  }
  await p.getByTestId('tool-ocr').click()
  await p.getByTestId('scan-text').click()
  const boxes = p.locator('.word-map button')
  await expect(boxes.first()).toBeVisible({ timeout: 30000 })
  await boxes.first().click()
  await p.getByTestId('copy-word').click()
  await expect
    .poll(() => p.evaluate(() => navigator.clipboard.readText()))
    .toBe(await boxes.first().getAttribute('title'))
  await p.getByTestId('copy-all').click()
  await expect.poll(() => p.evaluate(() => navigator.clipboard.readText())).toContain('STUDIO')
  await capture(p, 'editor-ocr')
  await p.getByTestId('tool-frames').click()
  await p.getByTestId('frame-circle').click()
  await p.getByTestId('tool-ocr').click()
  await expect(boxes).toHaveCount(0)
})
test('open the old-photo shortcut and the document shortcut, including mobile', async ({ page: p }) => {
  await p.goto('/#lab/image')
  await p.getByTestId('restore-on-upload').check()
  await p.locator('.uploadpanel input[type=file][multiple]').setInputFiles('public/media/aged.jpg')
  await expect(p.getByTestId('restoration-divider')).toBeVisible()
  await wait(p)
  await capture(p, 'editor-auto')
  await p.goto('/#lab/document')
  await p.locator('.uploadpanel input[type=file][multiple]').setInputFiles(await art(p, 'report', 'read'))
  await expect(p.getByTestId('restoration-divider')).toBeVisible()
  await wait(p)
  await p.setViewportSize({ width: 390, height: 864 })
  await p.getByTestId('theme-dot').click()
  await expect(p.locator('html')).toHaveAttribute('data-theme', 'light')
  expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})
test('local neural cutout, SVG fidelity mode and sample angle files', async ({ page: p }) => {
  await p.goto('/#editor')
  await wait(p)
  await p.getByTestId('tool-cut').click()
  await p.locator('.ps-props select').selectOption('ai')
  await wait(p)
  await p.getByTestId('cut-auto').click()
  await wait(p)
  await p.getByTestId('quick-svg').click()
  await p.getByTestId('trace-exact').click()
  await expect(p.getByTestId('svg-preview')).toBeVisible()
  const embedded = await p
    .getByTestId('svg-preview')
    .evaluate(async (el: HTMLImageElement) =>
      (await (await fetch(el.src)).text()).includes('data:image/png;base64,'),
    )
  expect(embedded).toBeTruthy()
  await p.keyboard.press('Escape')
  await p.goto('/#lab/model')
  await p.getByTestId('sample-angles').click()
  await expect(p.locator('.angle-list img')).toHaveCount(4)
  await p.getByTestId('hull-mode').click()
  await p.getByTestId('build-views').click()
  await expect(p.locator('.depth-info')).toBeVisible({ timeout: 30000 })
  await capture(p, 'sculpt-sample-views')
  await p.getByTestId('save-3d').click()
  await expect(p.getByTestId('open-saved-3d')).toBeVisible({ timeout: 30000 })
})
test('multi-view model and stereo relief save usable GLB', async ({ page: p }) => {
  await p.goto('/#lab/model')
  const input = p.getByTestId('model-input')
  await expect(p.getByTestId('mode-vessel')).toBeEnabled()
  const files = await Promise.all(['0', '1', '2', '3'].map((i) => art(p, 'v' + i, i)))
  await input.setInputFiles(files)
  await p.getByTestId('hull-mode').click()
  await p.getByTestId('build-views').click()
  await expect(p.locator('.depth-info')).toBeVisible({ timeout: 30000 })
  await capture(p, 'sculpt-angles')
  const download = async (mode: string) => {
    const [file] = await Promise.all([p.waitForEvent('download'), p.getByTestId('download-3d').click()])
    const raw = fs.readFileSync(await file.path())
    expect(raw.toString('ascii', 0, 4)).toBe('glTF')
    const meta = JSON.parse(raw.toString('utf8', 20, 20 + raw.readUInt32LE(12)))
    expect(meta.nodes[0].extras.mode).toBe(mode)
  }
  await download('hull')
  await input.setInputFiles([await art(p, 'left', 'pair1'), await art(p, 'right', 'pair2')])
  await p.getByTestId('stereo-mode').click()
  await p.getByTestId('build-views').click()
  await expect(p.locator('.depth-info canvas')).toBeVisible({ timeout: 30000 })
  await download('stereo')
  await p.setViewportSize({ width: 390, height: 880 })
  expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})
