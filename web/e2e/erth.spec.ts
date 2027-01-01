import { test, expect, Page } from '@playwright/test'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
const take = async (p: Page, name: string) => {
  if (name.startsWith('museum-') && name !== 'museum-tour')
    await expect(p.locator('.piece').first()).toBeVisible()
  if (name === 'science-en-light') await expect(p.locator('.pixgrid')).toBeVisible()
  await p.waitForTimeout(460)
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({
    style: '.toast{display:none!important}',
    path: path.resolve('../screenshots', name + '.png'),
    animations: 'disabled',
  })
}
const hash = async (p: Page, k: string) => {
  await p.goto('/#' + k)
  await p.waitForLoadState('networkidle')
  await p.waitForTimeout(270)
}
const checkWidth = async (p: Page, k: string) => {
  const delta = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (delta > 1)
    console.warn(
      'Overflow',
      k,
      delta,
      await p.evaluate(() =>
        Array.from(document.querySelectorAll('body *'))
          .filter(
            (x) => x.getBoundingClientRect().right > innerWidth + 1 || x.getBoundingClientRect().left < -1,
          )
          .slice(0, 8)
          .map((x) => [x.tagName, x.className]),
      ),
    )
  expect.soft(delta, k).toBeLessThanOrEqual(1)
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) console.log('HTTP', r.status(), r.url().split('?')[0])
  })
  await page.goto('/', { waitUntil: 'networkidle' })
})
test('homepage, comparison, navigation, languages and screen sizes', async ({ page: p }) => {
  await expect(p.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(p.locator('.hero h1')).toContainText('حياة أخرى')
  await p.locator('.hero input').focus()
  await p.keyboard.press('ArrowRight')
  await expect(p.locator('.hero input')).toHaveValue('40')
  for (const width of [320, 375, 390, 768, 1024, 1280, 1440, 1920, 2560]) {
    await p.setViewportSize({ width, height: width < 600 ? 880 : 955 })
    await checkWidth(p, 'home ' + width)
    if (width === 390 || width === 1440) await take(p, 'home-dark-' + width)
  }
  await p.locator('.tools .icon').first().click()
  for (const width of [1440, 390]) {
    await p.setViewportSize({ width, height: width === 390 ? 880 : 955 })
    await take(p, 'home-light-' + width)
  }
  await p.locator('.lang').first().click()
  await p.reload({ waitUntil: 'networkidle' })
  await expect(p.locator('html')).toHaveAttribute('dir', 'ltr')
  await expect(p.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(p.locator('.hero h1')).toContainText('Every memory')
  await p.setViewportSize({ width: 1440, height: 955 })
  await take(p, 'home-en-light')
  await p.locator('.playlink').click()
  await expect(p.locator('dialog')).toBeVisible()
  await p.keyboard.press('Escape')
  await p.keyboard.press('Control+k')
  await expect(p.locator('.commands')).toBeVisible()
  await p.keyboard.press('Escape')
  for (const k of [
    'museum',
    'museum/blue',
    'labs',
    'lab/document',
    'science',
    'how',
    'help',
    'privacy',
    'credits',
    'contact',
    'status',
    'settings',
    'dashboard',
    'notifications',
    'albums',
    'archive',
    'family',
    'workflow',
  ]) {
    await hash(p, k)
    await expect(p.locator('main')).toBeVisible()
    if (k === 'museum') await take(p, 'museum-en-light')
    if (k === 'science') await take(p, 'science-en-light')
    for (const width of [320, 768, 1440]) {
      await p.setViewportSize({ width, height: 955 })
      await p.waitForTimeout(110)
      await checkWidth(p, k + ' ' + width)
    }
  }
})
test('register, upload, edit, compare, passport, restore, and sign in', async ({ page: p }) => {
  const email = randomUUID() + '@example.test',
    password = randomUUID()
  await p.locator('button.login').click()
  await p.getByRole('button', { name: 'إنشاء حساب', exact: true }).click()
  await p.locator('input[name=name]').fill('باحث إرث')
  await p.locator('input[name=email]').fill(email)
  await p.locator('input[name=password]').fill(password)
  await p.locator('dialog input[type=checkbox]').check()
  await p.locator('dialog .primary').click()
  await expect(p.locator('.dashboard')).toBeVisible()
  if (await p.locator('dialog').isVisible()) await p.keyboard.press('Escape')
  await p.locator('.labcard').first().click()
  await p.locator('input[type=file]').first().setInputFiles('public/media/sanaa.webp')
  await expect(p.getByTestId('restore-classic')).toBeVisible()
  await p.locator('.ps-more a').first().click()
  await expect(p.locator('.editor')).toBeVisible()
  await p.locator('.tool-list button').first().click()
  await expect(p.locator('.editor .comparison')).toBeVisible()
  await p.locator('.controls .primary').click()
  await expect(p.locator('.prior-steps')).toBeVisible()
  await expect(p.getByTestId('restoration-divider')).toBeVisible()
  await p.locator('.ps-more a').first().click()
  await expect(p.locator('.center .facts')).toContainText('SSIM')
  await take(p, 'studio-dark')
  for (const width of [320, 390, 768, 1280, 1440]) {
    await p.setViewportSize({ width, height: 955 })
    await checkWidth(p, 'studio ' + width)
    if (width === 390) await take(p, 'studio-mobile')
  }
  await p.locator('.editor-heading button').nth(1).click()
  await p.locator('dialog .primary').click()
  await p.locator('.editor-heading a').first().click()
  await expect(p.locator('code').first()).toContainText('SHA-256')
  await p.getByRole('button', { name: 'تحقق من الأصل' }).click()
  await expect(p.getByText('البصمة متطابقة')).toBeVisible()
  await p.getByRole('button', { name: 'تعديل البيانات' }).click()
  await p.locator('input[name=place]').fill('صنعاء')
  await p.locator('.passport form .primary').click()
  await expect(p.getByText('صنعاء', { exact: true })).toBeVisible()
  await hash(p, 'archive')
  await p.locator('input[type=search]').fill('صنعاء')
  await expect(p.locator('.filecard')).toHaveCount(1)
  await p.locator('.filecard .row button').last().click()
  await expect(p.locator('.filecard')).toHaveCount(0)
  await p.getByRole('button', { name: 'سلة المحذوفات' }).click()
  await p.getByRole('button', { name: 'استعادة' }).click()
  await hash(p, 'dashboard')
  await expect(p.locator('.filecard')).toHaveCount(1)
  await take(p, 'dashboard-dark')
  await hash(p, 'settings')
  await p.getByRole('button', { name: 'تسجيل الخروج' }).click()
  await p.locator('button.login').click()
  await p.locator('input[name=email]').fill(email)
  await p.locator('input[name=password]').fill(password)
  await p.locator('dialog .primary').click()
  await expect(p.locator('.filecard')).toHaveCount(1)
  await hash(p, 'albums')
  await p.locator('.groupnames button').first().click()
  await p.getByRole('button', { name: 'استعادة المشروع' }).click()
  await expect(p.locator('.edit-row')).toHaveCount(1)
})
test('samples, local OCR, audio, video, mesh, workflow and science', async ({ page: p }) => {
  await hash(p, 'museum')
  await take(p, 'museum-dark')
  await p.getByRole('button', { name: 'جولة ثلاثية الأبعاد' }).click()
  await expect(p.locator('.room canvas')).toBeVisible()
  await p.waitForTimeout(1200)
  await take(p, 'museum-tour')
  for (const kind of ['document', 'audio', 'video', 'model']) {
    await hash(p, 'lab/' + kind)
    await p.getByRole('button', { name: 'جرّب عيّنة تعليمية' }).click()
    await expect(p.locator('.editor')).toBeVisible()
    const tool = {
      document: 'استخراج النص العربي',
      audio: 'توحيد مستوى الصوت',
      video: 'استخراج إطار',
      model: 'تحويل المجسم',
    }[kind]!
    if (kind === 'model') {
      await expect(p.locator('.renderer canvas')).toBeVisible()
      await p.waitForTimeout(800)
      await take(p, 'model-dark')
    }
    await p.locator('.tool-list button').filter({ hasText: tool }).click()
    await p.locator('.controls .primary').click()
    await expect(p.locator('.joblist')).toContainText('اكتملت المعالجة', { timeout: 27000 })
    if (kind === 'document') await expect(p.locator('textarea')).toHaveValue(/الذاكرة/)
    if (kind === 'audio') await expect(p.locator('canvas.gram')).toBeVisible()
  }
  await hash(p, 'workflow')
  await expect(p.locator('.react-flow__node')).toHaveCount(4)
  await p.locator('.title .primary').click()
  await expect(p.locator('.joblist')).toContainText('اكتملت المعالجة', { timeout: 25000 })
  await take(p, 'workflow-dark')
  await hash(p, 'science')
  await p.getByRole('button', { name: 'مقارنة الخوارزميات' }).click()
  await p.getByRole('button', { name: 'شغّل التجربة' }).click()
  await expect(p.locator('.facts')).toContainText('SSIM', { timeout: 30000 })
  await take(p, 'comparison-dark')
})
