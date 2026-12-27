import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60000,
  // Each page fills a graphics card, so only two run side by side.
  workers: 2,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5191',
    channel: 'chrome',
    launchOptions: { args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: 'npx vite preview --port 5191 --strictPort',
    url: 'http://localhost:5191',
    reuseExistingServer: false,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 720 } } },
    { name: 'phone', testMatch: /phone/, use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
})
