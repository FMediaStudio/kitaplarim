import { expect, test, type Page } from '@playwright/test'
import { add, bars, epub, fakeVoice, open } from './araclar'

const tool = (p: Page, name: string) => p.getByRole('button', { name, exact: true })

// Çalınan sesin kendisi ölçülür; hoparlöre gerek yoktur.
const kulak = (page: Page) => page.addInitScript(() => {
  const w = window as any
  w.calan = []
  const st = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...a: any) {
    const d = this.buffer!.getChannelData(0); let t = 0, k = 0
    for (const x of d) { t += x * x; k = Math.max(k, Math.abs(x)) }
    w.calan.push({ sn: this.buffer!.duration, guc: Math.sqrt(t / d.length), tepe: k, an: performance.now() })
    return st.apply(this, a)
  }
})
const hazirla = async (page: Page, diller?: string[]) => {
  await fakeVoice(page, diller); await kulak(page)
  await page.goto('/'); await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/); await bars(page); await tool(page, 'Dinle').click()
}
const calan = (page: Page) => page.evaluate(() => (window as any).calan as { sn: number; guc: number; tepe: number; an: number }[])
const said = (page: Page) => page.evaluate(() => (window as any).said.length as number)

for (const ad of ['EMA', 'Okur']) test(`${ad} iner, seçilir ve gerçekten konuşur; internetsiz de okur`, async ({ page, context }) => {
  test.setTimeout(150_000)
  await hazirla(page)
  await page.getByRole('button', { name: /^Ses \d/ }).click()
  await expect(page.getByRole('radio', { name: new RegExp(ad) })).toBeDisabled()
  await page.getByRole('button', { name: `${ad} sesini indir` }).click()
  await expect(page.getByRole('radio', { name: new RegExp(ad) })).toBeChecked({ timeout: 60_000 })
  await expect.poll(async () => (await calan(page)).length, { timeout: 60_000 }).toBeGreaterThan(2)
  for (const c of await calan(page)) { expect(c.sn).toBeGreaterThan(.5); expect(c.sn).toBeLessThan(12); expect(c.guc).toBeGreaterThan(.01); expect(c.tepe).toBeLessThanOrEqual(1.05) }
  await expect(page.getByRole('button', { name: 'Duraklat' })).toBeVisible()
  // Cihaz sesine dönülür, doğal ses susar.
  const n = await said(page)
  await page.getByRole('radio', { name: /Cihazın sesi/ }).check()
  await expect.poll(() => said(page)).toBeGreaterThan(n)
  await page.getByRole('radio', { name: new RegExp(ad) }).check()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await context.setOffline(true)
  await page.reload()
  await bars(page); await tool(page, 'Dinle').click()
  await expect.poll(async () => (await calan(page)).length, { timeout: 60_000 }).toBeGreaterThan(0)
  expect(await said(page)).toBe(0)
})

test('cihazda Türkçe ses yoksa doğal ses önerilir; indirme durdurulabilir ve hata söylenir', async ({ page, context }) => {
  await context.route('**/ses/**', r => r.abort())
  await hazirla(page, ['en-US'])
  await expect(page.getByText(/Türkçe konuşma sesi yok/)).toBeVisible()
  const al = page.getByRole('button', { name: 'EMA sesini indir' })
  await expect(al).toHaveText(/\d+ MB/)
  await al.click()
  await expect(page.getByText(/Ses indirilemedi/)).toBeVisible()
  await context.unroute('**/ses/**'); await context.route('**/ses/**', () => {})
  await al.click(); await page.getByRole('button', { name: 'Durdur' }).click()
  await expect(al).toBeEnabled()
  await expect(page.getByRole('radio', { name: /EMA/ })).toBeDisabled()
})
