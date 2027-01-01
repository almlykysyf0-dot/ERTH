import { test, expect } from '@playwright/test'
import fs from 'node:fs'

test('four real photos produce a panelled seat, with the same GLB available after download and save', async ({
  page,
}) => {
  const id = (name: string) => page.getByTestId(name)
  await page.goto('/#lab/model')
  await id('sample-seat').click()
  await expect(id('fit-seating')).toBeChecked()
  await expect(id('fusion-quality')).toHaveValue('fine')
  await id('build-views').click()
  await expect(page.locator('.depth-info')).toContainText('مقعد منجّد', { timeout: 75000 })
  for (const side of ['front', 'right', 'back', 'left', 'top']) {
    await id('view-' + side).click()
    await expect(id('view-' + side)).toHaveAttribute('aria-pressed', 'true')
  }
  const [file] = await Promise.all([page.waitForEvent('download'), id('download-3d').click()])
  const raw = fs.readFileSync(await file.path())
  const meta = JSON.parse(raw.toString('utf8', 20, 20 + raw.readUInt32LE(12)))
  expect(meta.nodes[0].extras).toMatchObject({ mode: 'fusion', structure: 'upholstery', views: 4 })
  await id('save-3d').click()
  await expect(id('open-saved-3d')).toBeVisible({ timeout: 30000 })
  const href = await id('open-saved-3d').getAttribute('href')
  const saved = await page.request.get('/api/file/' + href!.split('/')[1])
  expect(saved.ok()).toBe(true)
  expect((await saved.body()).equals(raw)).toBe(true)
  await id('open-saved-3d').click()
  await page.reload()
  await expect(page.locator('.modelview .renderer').first()).toHaveAttribute('data-ready', 'true', {
    timeout: 25000,
  })
})
