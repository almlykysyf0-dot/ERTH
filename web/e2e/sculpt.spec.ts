import { test, expect, type Page } from '@playwright/test'
import path from 'node:path'
import fs from 'node:fs'
async function start(p: Page) {
  await p.goto('/#lab/model')
  await expect(p.getByTestId('3d-view').locator('canvas')).toBeVisible()
  await expect(p.getByTestId('mode-vessel')).toHaveAttribute('aria-pressed', 'true')
}
async function capture(p: Page, name: string) {
  await p.evaluate(() => document.fonts.ready)
  await p.mouse.move(2, 2)
  await p.waitForTimeout(430)
  await p.screenshot({
    path: path.resolve('../screenshots', name + '.png'),
    animations: 'disabled',
    style: '.toast{display:none!important}',
  })
}
async function glb(p: Page, mode: string) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.getByTestId('download-3d').click()])
  expect(file.suggestedFilename()).toMatch(/\.glb$/)
  const raw = fs.readFileSync(await file.path())
  expect(raw.toString('ascii', 0, 4)).toBe('glTF')
  const meta = JSON.parse(raw.toString('utf8', 20, 20 + raw.readUInt32LE(12)))
  expect(meta.images[0].bufferView).toBeDefined()
  expect(meta.nodes[0].extras.mode).toBe(mode)
  expect(meta.meshes[0].primitives.length).toBe(1)
}
test('choose a photo in the 3D lab, inspect the source, download and save a real model', async ({
  page: p,
}) => {
  await start(p)
  const input = p.getByTestId('model-input')
  for (const ext of ['.jpg', '.png', '.webp', '.glb', '.obj'])
    expect(await input.getAttribute('accept')).toContain(ext)
  await capture(p, 'sculpt-lab')
  const chooser = p.waitForEvent('filechooser')
  await p.getByTestId('pick-model-photo').click()
  await (await chooser).setFiles('public/media/02-cobalt.png')
  await expect(p.locator('.sculpt-source')).toContainText('02-cobalt.png')
  await p.getByTestId('show-source').click()
  await expect(p.getByTestId('source-preview')).toBeVisible()
  await expect(p.getByTestId('source-preview')).toHaveAttribute('src', /^blob:/)
  await p.getByTestId('show-3d').click()
  await p.getByTestId('vessel-width').press('ArrowLeft')
  await expect(p.getByTestId('vessel-width')).toHaveValue('99')
  await p.getByTestId('wire-3d').click()
  await glb(p, 'vessel')
  await p.getByTestId('save-3d').click()
  await p.getByTestId('open-saved-3d').click()
  await expect(p.locator('.modelview .renderer canvas').first()).toBeVisible()
  await expect(p.locator('.editor-heading')).toContainText('02-cobalt-vessel.glb')
})
test('ordinary photos, broken file, phone widths and existing OBJ input', async ({ page: p }) => {
  await start(p)
  const input = p.getByTestId('model-input')
  await input.setInputFiles('public/media/gate.jpg')
  await expect(p.locator('.sculpt-source')).toContainText('gate.jpg')
  await expect(p.getByTestId('mode-relief')).toHaveAttribute('aria-pressed', 'true')
  await p.getByTestId('relief-depth').press('ArrowRight')
  await capture(p, 'sculpt-relief')
  await glb(p, 'relief')
  await input.setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('broken') })
  await expect(p.locator('.sculpt .bad')).toBeVisible()
  await input.setInputFiles('public/media/velvet.webp')
  await expect(p.locator('.sculpt-source')).toContainText('velvet.webp')
  await p.getByTestId('model-example-2').click()
  await expect(p.getByTestId('mode-vessel')).toHaveAttribute('aria-pressed', 'true')
  for (const width of [320, 390, 765, 821, 1024, 1440]) {
    await p.setViewportSize({ width, height: 960 })
    await p.waitForTimeout(150)
    expect
      .soft(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'width ' + width)
      .toBeLessThanOrEqual(1)
    if (width === 390) await capture(p, 'sculpt-phone')
  }
  await input.setInputFiles('public/media/vessel.obj')
  await expect(p.locator('.modelview .renderer canvas').first()).toBeVisible()
})
test('use the edited canvas, then return to the editor or reopen the source from the 3D lab archive', async ({
  page: p,
}) => {
  await p.goto('/#editor')
  await expect(p.locator('.ps-paper canvas')).toHaveAttribute('data-ready', 'true')
  for (const width of [320, 365, 375, 390, 420, 768, 850, 1024, 1120, 1440]) {
    await p.setViewportSize({ width, height: 955 })
    expect
      .soft(await p.locator('.ps-head').evaluate((el) => el.scrollWidth - el.clientWidth), 'editor ' + width)
      .toBeLessThanOrEqual(1)
  }
  await p.getByTestId('quick-3d').click()
  await expect(p.locator('dialog .sculpt-viewport canvas')).toBeVisible()
  await capture(p, 'sculpt-from-editor')
  await p.keyboard.press('Escape')
  await expect(p.locator('.ps-paper canvas')).toHaveAttribute('data-ready', 'true')
  await p.goto('/#lab/model')
  await p.getByTestId('model-archive').click()
  await p.locator('.sculpt-library button').first().click()
  await expect(p.locator('.sculpt-source')).toContainText('product.webp')
  await expect(p.getByTestId('3d-view').locator('canvas')).toBeVisible()
})
test('drop or paste a picture in the same lab, then switch to the English interface', async ({ page: p }) => {
  await start(p)
  for (const type of ['drop', 'paste']) {
    await p.evaluate(async (type) => {
      const data = new DataTransfer()
      const image = await fetch('/media/03-palm.png').then((r) => r.blob())
      data.items.add(new File([image], type + '.png', { type: 'image/png' }))
      if (type === 'drop')
        document
          .querySelector('.sculpt-drop')!
          .dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
      else
        document.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        )
    }, type)
    await expect(p.locator('.sculpt-source')).toContainText(type + '.png')
    await expect(p.getByTestId('mode-vessel')).toHaveAttribute('aria-pressed', 'true')
  }
  await p.locator('.lang').first().click()
  await expect(p.getByTestId('pick-model-photo')).toHaveText('Upload photo or model')
  await p.setViewportSize({ width: 375, height: 810 })
  expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})
