import { test, expect } from '@playwright/test'
import fs from 'node:fs'

test('multi-view generation is temporary and a manual save reopens the exact GLB after reload', async ({
  page,
}) => {
  const id = (key: string) => page.getByTestId(key)
  const uploads: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/upload') uploads.push(r.url())
  })
  await page.goto('/#lab/model')
  await id('sample-angles').click()
  await id('hull-mode').click()
  // Chromium can evict a large response before response.body() reads it.
  // Its fallback issues a GET, but generation is POST-only. Capture the real
  // response before passing it unchanged to the viewer.
  let original = Buffer.alloc(0) as Buffer
  await page.route('**/api/photo/depth', async (route) => {
    expect(route.request().method()).toBe('POST')
    const response = await route.fetch()
    expect(response.ok()).toBe(true)
    original = await response.body()
    await route.fulfill({ response })
  })
  await id('build-views').click()
  await expect(id('3d-stage')).toHaveAttribute('data-mode', 'hull', { timeout: 30000 })
  await expect(id('view-front')).toHaveAttribute('aria-pressed', 'true')
  expect(original.subarray(0, 4).toString()).toBe('glTF')
  expect(original.readUInt32LE(8)).toBe(original.length)
  await id('view-right').click()
  await id('wire-3d').click()
  const [download] = await Promise.all([page.waitForEvent('download'), id('download-3d').click()])
  expect(fs.readFileSync(await download.path()).equals(original)).toBe(true)
  expect(uploads).toHaveLength(0)
  await id('save-3d').click()
  const open = id('open-saved-3d')
  await expect(open).toBeVisible({ timeout: 30000 })
  expect(uploads).toHaveLength(1)
  const href = await open.getAttribute('href')
  expect(href).toMatch(/^#studio\/[^/]+\/original$/)
  await open.click()
  await expect(page.locator('.modelview .renderer').first()).toHaveAttribute('data-ready', 'true')
  await page.reload()
  await expect(page.locator('.modelview .renderer').first()).toHaveAttribute('data-ready', 'true')
  const file = await page.request.get('/api/file/' + href!.split('/')[1])
  expect(file.ok()).toBe(true)
  expect((await file.body()).equals(original)).toBe(true)
})
