import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './e2e',
  timeout: 120000,
  retries: 0,
  workers: 1,
  reporter: 'list',
  expect: { timeout: 14000 },
  use: {
    channel: process.env.ERTH_BROWSER || 'chrome',
    baseURL: process.env.ERTH_TEST_URL || 'http://127.0.0.1:8756',
    viewport: { width: 1440, height: 955 },
    headless: true,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
  },
})
