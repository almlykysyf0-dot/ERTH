import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: { include: ['unit/**/*.test.tsx'], environment: 'jsdom' },
  esbuild: { jsx: 'automatic' },
})
