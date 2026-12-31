import { defineConfig } from '@playwright/test'
// Başka bir sürümü sınamak için: PORT=4183 DIST=dist-deneme npx playwright test
const port = +(process.env.PORT ?? 4173), dist = process.env.DIST ?? 'dist'
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
export default defineConfig({
  testDir: 'tests/e2e', timeout: 45_000, expect: { timeout: 8_000 }, fullyParallel: true, workers: '50%', reporter: 'list',
  use: { channel: 'chrome', baseURL: `http://localhost:${port}`, trace: 'retain-on-failure', locale: 'tr-TR' },
  webServer: { command: `npx vite preview --host 127.0.0.1 --port ${port} --strictPort --bypass-lock --outDir ${dist}`, port, reuseExistingServer: true },
  projects: [{ name: 'telefon', use: phone }, { name: 'bilgisayar', use: { viewport: { width: 1280, height: 800 } } }],
})
