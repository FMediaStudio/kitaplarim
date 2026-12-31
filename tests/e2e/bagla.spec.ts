import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test'
import { add, connect, epub, FakeGitHub } from './araclar'

const tool = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function device(browser: Browser, info: TestInfo, gh: FakeGitHub) {
  const ctx = await browser.newContext({ ...info.project.use, serviceWorkers: 'block' })
  await gh.attach(ctx)
  return ctx.newPage()
}
/** Kamera yerine window.goster ile verilen resmi gösterir; kod bağımsız bir okuyucuyla çözülür. */
async function camera(p: Page, izin = true) {
  await p.addInitScript({ path: 'node_modules/jsqr/dist/jsQR.js' })
  await p.addInitScript((izin: boolean) => {
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!, w = window as any
    c.width = c.height = 600
    w.goster = (src: string) => new Promise<void>(ok => { const i = new Image(); i.onload = () => { w.resim = i; ok() }; i.src = src })
    setInterval(() => { g.fillStyle = '#777'; g.fillRect(0, 0, 600, 600); if (w.resim) g.drawImage(w.resim, 60, 60, 480, 480) }, 100)
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => {
      if (!izin) throw new DOMException('', 'NotAllowedError')
      return w.akis = c.captureStream(10)
    } } })
    w.BarcodeDetector = class {
      static getSupportedFormats = async () => ['qr_code']
      async detect(v: HTMLVideoElement) {
        const k = document.createElement('canvas'); k.width = k.height = 600
        const x = k.getContext('2d')!; x.drawImage(v, 0, 0, 600, 600)
        const r = w.jsQR(x.getImageData(0, 0, 600, 600).data, 600, 600)
        return r ? [{ rawValue: r.data }] : []
      }
    }
  }, izin)
}
const kod = (p: Page) => p.locator('.karekod').evaluate(e => { const s = e.cloneNode(true) as SVGElement; s.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); s.setAttribute('width', '600'); s.setAttribute('height', '600'); return 'data:image/svg+xml,' + encodeURIComponent(s.outerHTML) })

test('kare kodla ikinci cihaz bağlanır ve kitap gelir', async ({ browser }, info) => {
  const gh = new FakeGitHub(), a = await device(browser, info, gh), b = await device(browser, info, gh)
  await a.goto('/'); await add(a, 'a.epub', epub(), /Issız Ağaç/); await connect(a, 'Bilgisayar')
  await expect(a.getByText('Son eşitleme', { exact: false })).toBeVisible()
  await tool(a, 'Telefonu bağla').click()
  const resim = await kod(a)
  await camera(b)
  await b.goto('/#/esitleme')
  await tool(b, 'Kare kodu okut').click()
  await b.evaluate(r => (window as any).goster(r), resim)
  // Kullanıcı onaylamadan hiçbir yere bağlanılmaz.
  await expect(b.getByText('ben/veri')).toBeVisible()
  const once = gh.log.length
  await b.waitForTimeout(500)
  expect(gh.log.length).toBe(once)
  expect(await b.evaluate(() => (window as any).akis.getTracks().every((t: MediaStreamTrack) => t.readyState === 'ended'))).toBe(true)
  await tool(b, 'Bağlan').click()
  await expect(b.getByText('Son eşitleme', { exact: false })).toBeVisible()
  // Anahtar adrese, geçmişe, yerel depoya ya da sayfadaki yazılara düşmez.
  expect(b.url()).not.toContain('deneme')
  expect(await b.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state, document.body.innerHTML]))).not.toContain('deneme')
  await b.goto('/#/')
  await expect(b.getByRole('link', { name: /Issız Ağaç/ })).toBeVisible()
})

test('kod süre dolunca, sayfa gizlenince ve eşitleme kapanınca kaybolur', async ({ browser }, info) => {
  const a = await device(browser, info, new FakeGitHub())
  await a.clock.install()
  await connect(a, 'Bilgisayar')
  await expect(a.getByText('Son eşitleme', { exact: false })).toBeVisible()
  const qr = a.locator('.karekod')
  await expect(qr).toHaveCount(0)
  await tool(a, 'Telefonu bağla').click(); await expect(qr).toBeVisible()
  await a.clock.runFor(50_000); await expect(qr).toBeVisible()
  await a.clock.runFor(11_000); await expect(qr).toHaveCount(0)
  await tool(a, 'Telefonu bağla').click(); await expect(qr).toBeVisible()
  await a.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  await expect(qr).toHaveCount(0)
  await a.evaluate(() => { delete (document as any).hidden })
  await tool(a, 'Telefonu bağla').click(); await expect(qr).toBeVisible()
  await tool(a, 'Eşitlemeyi kapat').click(); await expect(qr).toHaveCount(0)
})

test('yabancı kod, izin verilmeyen kamera ve desteklemeyen tarayıcı', async ({ browser }, info) => {
  const gh = new FakeGitHub(), a = await device(browser, info, gh)
  await camera(a)
  await a.goto('/#/esitleme')
  await tool(a, 'Kare kodu okut').click()
  const yabanci = await a.evaluate(() => new Promise<string>(ok => { const c = document.createElement('canvas'); c.width = c.height = 1; ok(c.toDataURL()) }))
  await a.evaluate(r => { (window as any).BarcodeDetector.prototype.detect = async () => [{ rawValue: 'https://kotu.example/?x=KITAPLARIM1:' }]; return (window as any).goster(r) }, yabanci)
  await expect(a.getByText('Bu kod Kitaplarım’a ait değil', { exact: false })).toBeVisible()
  await tool(a, 'Vazgeç').click()
  expect(await a.evaluate(() => (window as any).akis.getTracks().every((t: MediaStreamTrack) => t.readyState === 'ended'))).toBe(true)
  const b = await device(browser, info, gh)
  await camera(b, false)
  await b.goto('/#/esitleme')
  await tool(b, 'Kare kodu okut').click()
  await expect(b.getByText('Kamera izni verilmedi', { exact: false })).toBeVisible()
  const c = await device(browser, info, gh)
  await c.addInitScript(() => { delete (window as any).BarcodeDetector })
  await c.goto('/#/esitleme')
  await expect(c.getByLabel('Erişim anahtarı')).toBeVisible()
  await expect(tool(c, 'Kare kodu okut')).toHaveCount(0)
  expect(gh.log).toEqual([])
})
