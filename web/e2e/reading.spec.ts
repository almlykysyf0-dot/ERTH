import { test, expect } from '@playwright/test'

test('select visible English and Arabic words directly, copy a range and rescan one line', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#editor')
  const canvas = page.locator('.ps-paper canvas')
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await page.getByTestId('open-photo').setInputFiles('public/media/page.png')
  await expect(page.locator('.ps-name')).toContainText('page.png')
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30000 })
  await page.getByTestId('tool-ocr').click()
  const scan = page.getByTestId('scan-text')
  await scan.click()
  const word = (s: string) => page.locator('.word-map button[title="' + s + '"]')
  await expect(word('ERTH')).toBeVisible({ timeout: 30000 })
  const first = (await word('ERTH').boundingBox())!
  const last = (await word('ARCHIVE').boundingBox())!
  const next = (await word('human').boundingBox())!
  await expect(word('ERTH')).toHaveCSS('min-height', '0px')
  await expect(word('ERTH')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
  await page.mouse.down()
  await page.mouse.move(next.x + next.width / 2, next.y + next.height / 2, { steps: 8 })
  await page.mouse.up()
  const text = 'ERTH DIGITAL ARCHIVE\nPreserving human'
  await expect(page.getByTestId('read-selection')).toHaveText(text)
  await expect(word('ERTH')).toHaveCSS('background-color', /^rgba\(43, 153, 255, 0\./)
  await page.keyboard.press('Control+c')
  await expect
    .poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).replace(/\r\n/g, '\n')))
    .toBe(text)
  await word('إرث').click()
  await page.getByTestId('copy-word').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('إرث')
  await page.getByTestId('edit-word').click()
  await page.getByTestId('correct-word').fill('تعديل')
  await page.getByTestId('confirm-word').click()
  await page.getByTestId('copy-word').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('تعديل')
  await page.getByTestId('exclude-word').click()
  await expect(word('تعديل')).toHaveCount(0)
  await page.getByTestId('restore-reading').click()
  await expect(word('إرث')).toBeVisible()
  await page.getByTestId('read-area').click()
  await expect(scan).toBeDisabled()
  await page.mouse.move(first.x - 8, first.y - 8)
  await page.mouse.down()
  await page.mouse.move(last.x + last.width + 8, last.y + last.height + 8, { steps: 4 })
  await page.mouse.up()
  await scan.click()
  await expect(word('ARCHIVE')).toBeVisible({ timeout: 30000 })
  await expect(word('human')).toHaveCount(0)
  const reread = (await word('ARCHIVE').boundingBox())!
  expect(Math.abs(reread.y - last.y)).toBeLessThan(4)
  expect(Math.abs(reread.x - last.x)).toBeLessThan(4)
})
