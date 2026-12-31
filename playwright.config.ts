import { defineConfig } from '@playwright/test'
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
export default defineConfig({
  testDir: 'tests/e2e', timeout: 45_000, expect: { timeout: 8_000 }, fullyParallel: true, workers: '50%', reporter: 'list',
  use: { channel: 'chrome', baseURL: 'http://localhost:4173', trace: 'retain-on-failure', locale: 'tr-TR' },
  webServer: { command: 'npm run preview', port: 4173, reuseExistingServer: true },
  projects: [{ name: 'telefon', use: phone }, { name: 'bilgisayar', use: { viewport: { width: 1280, height: 800 } } }],
})
