import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  // Packed car models: given a hashed name like any other asset, so they can be cached for good.
  assetsInclude: ['**/*.car'],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 120000 },
})
