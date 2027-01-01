import { expect, test } from '@playwright/test'
import fs from 'node:fs'

test('manual rig, keyed wrist depth and attached effect survive a project round trip', async ({ page }) => {
  const id = (key: string) => page.getByTestId(key)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/#motion')
  // A geometric cutout deliberately has no detectable pose. The manual editor
  // should work without a test photograph, remote model service or saved draft.
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 270
    canvas.height = 400
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#3d8068'
    ctx.fillRect(20, 10, 230, 380)
    return canvas.toDataURL().split(',')[1]
  })
  await id('mt-start').setInputFiles({
    name: 'cutout.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  const manual = page.locator('.mt-manual canvas')
  await expect(manual).toBeVisible({ timeout: 40000 })
  const points = [
    [135, 45],
    [185, 95],
    [210, 140],
    [230, 185],
    [85, 95],
    [60, 140],
    [40, 185],
    [165, 210],
    [170, 285],
    [175, 365],
    [105, 210],
    [100, 285],
    [95, 365],
  ]
  for (const [x, y] of points) await manual.click({ position: { x, y } })
  await expect(id('mt-stage')).toBeVisible()
  await expect(id('mt-joint')).toHaveValue('16')
  await expect(id('mt-x')).toHaveValue('40')
  await id('mt-mode-2').click()
  await id('mt-time').fill('1')
  await id('mt-depth').fill('35')
  await expect(id('mt-z')).toHaveValue('-35')
  await expect(id('mt-key')).toHaveAttribute('aria-pressed', 'true')
  await id('mt-orbit').click()
  await id('mt-angle-1').click()
  await id('mt-orbit').click()
  const handle = await id('mt-pose-0-1').boundingBox()
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle!.x + handle!.width / 2 + 50, handle!.y + handle!.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect(id('mt-pose-0-1')).not.toHaveAttribute('title', /^1\.00s/)
  await id('mt-undo').click()
  await id('mt-time').fill('1')
  await id('mt-tab-3').click()
  await id('mt-fire').click()
  const [download] = await Promise.all([page.waitForEvent('download'), id('mt-save').click()])
  expect(download.suggestedFilename()).toMatch(/\.motion\.json$/)
  const buffer = fs.readFileSync(await download.path())
  const project = JSON.parse(buffer.toString('utf8'))
  expect(project.assets.original).toMatch(/^data:image\/png;base64,/)
  expect(project.scene.actors[0].keys).toHaveLength(2)
  expect(project.scene.actors[0].keys[1].pose[16].z).toBe(-35)
  expect(project.scene.effects).toMatchObject([{ kind: 'fire', joint: 16, start: 1 }])

  await page.reload()
  await id('mt-open').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer,
  })
  await expect(id('mt-stage')).toBeVisible()
  await expect(id('mt-z')).toHaveValue('0')
  await id('mt-time').fill('1')
  await expect(id('mt-z')).toHaveValue('-35')
  await expect(page.locator('.mt-track strong')).toHaveCount(1)
  await id('mt-undo').click()
  await expect(page.locator('.mt-track strong')).toHaveCount(0)
  await id('mt-undo').click()
  await expect(id('mt-z')).toHaveValue('0')
  expect(errors).toEqual([])
})
