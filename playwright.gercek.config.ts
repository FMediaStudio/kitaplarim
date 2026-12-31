import { defineConfig } from '@playwright/test'
export default defineConfig({ testDir: 'tests/gercek', timeout: 180_000, expect: { timeout: 8_000 }, reporter: 'list', use: { channel: 'chrome', locale: 'tr-TR' } })
