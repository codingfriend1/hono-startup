import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.js'],
    setupFiles: ['temporal-polyfill/global'],
  },
})
