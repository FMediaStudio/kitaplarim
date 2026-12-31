// Gerçek GitHub'a karşı iki cihaz denemesi. Elle çalıştırılır:
//   DEPO=kullanici/depo ADRES=https://… npx playwright test -c playwright.gercek.config.ts
// Uygulamaya anahtar verilmez; istekler bu bilgisayarda girişi yapılmış `gh` aracıyla iletilir.
import { spawn } from 'node:child_process'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { add, epub, open, pos, select } from '../e2e/araclar'

const repo = process.env.DEPO!, url = process.env.ADRES!
const log: string[] = []
const gh = (args: string[], input?: string) => new Promise<{ status: number; body: Buffer }>(ok => {
  const p = spawn('gh', ['api', '-i', ...args], { stdio: ['pipe', 'pipe', 'ignore'] }), out: Buffer[] = []
  p.stdout.on('data', d => out.push(d))
  p.on('close', () => { const b = Buffer.concat(out), i = b.indexOf('\r\n\r\n'); ok({ status: +(b.toString('latin1', 0, 40).match(/ (\d{3})/)?.[1] ?? 502), body: b.subarray(i + 4) }) })
  p.stdin.end(input ?? '')
})
async function attach(ctx: BrowserContext, who: string) {
  await ctx.route('https://api.github.com/**', async route => {
    const r = route.request(), path = new URL(r.url()).pathname
    if (!path.startsWith(`/repos/${repo}`)) return route.abort()
    const body = r.postData()
    // `gh` ikili dosyayı bozduğu için kitaplar base64 olarak istenip burada çözülür.
    const book = r.method() === 'GET' && /kitaplar\/./.test(path)
    const res = await gh([path.slice(1), '-X', r.method(), '-H', `Accept: ${book ? 'application/vnd.github+json' : r.headers().accept}`, ...(body ? ['--input', '-'] : [])], body ?? undefined)
    if (book && res.status === 200) res.body = Buffer.from(JSON.parse(res.body.toString()).content, 'base64')
    log.push(`${who} ${r.method()} ${path.replace(`/repos/${repo}`, '')} ${res.status}`)
    await route.fulfill({ status: res.status, headers: { 'access-control-allow-origin': '*' }, body: res.body })
  })
}
async function connect(p: Page, name: string) {
  await p.goto(`${url}#/esitleme`)
  await p.getByLabel('Depo', { exact: true }).fill(repo)
  await p.getByLabel('Erişim anahtarı').fill('gh-araciligiyla')
  await p.getByLabel('Bu cihazın adı').fill(name)
  await p.getByRole('button', { name: 'Eşitlemeyi aç' }).click()
  await expect(p.getByText('Son eşitleme', { exact: false })).toBeVisible({ timeout: 40_000 })
}
const synced = (p: Page) => expect(p.locator('.esit.tamam')).toBeVisible({ timeout: 40_000 })

test('bilgisayar ve telefon gerçek GitHub üzerinden eşitlenir', async ({ browser }) => {
  const pcCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const telCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await attach(pcCtx, 'pc'); await attach(telCtx, 'tel')
  const pc = await pcCtx.newPage(), tel = await telCtx.newPage()
  const title = `Eşitleme Denemesi ${Date.now()}`
  try {
    await pc.goto(url)
    await add(pc, 'a.epub', epub({ title }), title)
    await connect(pc, 'Bilgisayar')
    await pc.goto(`${url}#/`); await synced(pc)
    await open(pc, title)
    await pc.getByRole('button', { name: 'Bölüm 3', exact: true }).click(); await pc.waitForTimeout(1200)
    const text = await select(pc)
    await pc.getByRole('button', { name: 'Mavi ile çiz' }).click(); await pc.waitForTimeout(300)
    await pc.getByRole('link', { name: /Kitaplarım/ }).click(); await pc.waitForTimeout(1000); await synced(pc)

    const t0 = Date.now()
    await connect(tel, 'Telefon')
    await tel.goto(`${url}#/`)
    await expect(tel.getByRole('link', { name: title })).toContainText('%', { timeout: 20_000 })
    await open(tel, title)
    console.log('telefon hazır (ms):', Date.now() - t0)
    expect((await pos(tel)).loc).toBe((await pos(pc)).loc)
    await tel.getByRole('button', { name: 'Notlar', exact: true }).click()
    await expect(tel.locator('.notlar .alinti')).toHaveText(text)
    await tel.getByRole('button', { name: 'Kapat', exact: true }).click()

    // Telefonda ilerle, bilgisayarda aynı yerden aç.
    await tel.getByRole('button', { name: 'İçindekiler' }).click()
    await tel.getByRole('button', { name: 'Bölüm 5', exact: true }).click(); await tel.waitForTimeout(1200)
    await tel.getByRole('link', { name: /Kitaplarım/ }).click(); await tel.waitForTimeout(1000); await synced(tel)
    const t1 = Date.now()
    await open(pc, title); await pc.waitForTimeout(3000)
    console.log('bilgisayarda açılış (ms):', Date.now() - t1)
    expect((await pos(pc)).label).toBe('Bölüm 5')
    expect((await pos(pc)).loc).toBe((await pos(tel)).loc)
    await pc.getByRole('link', { name: /Kitaplarım/ }).click()

    // Bilgisayarda sil, telefondan ve depodan kalksın.
    await pc.getByRole('button', { name: `${title} seçenekleri` }).click()
    await pc.getByRole('button', { name: 'Kitabı sil' }).click(); await pc.waitForTimeout(1000); await synced(pc)
    await tel.reload(); await expect(tel.getByRole('link', { name: title })).toHaveCount(0, { timeout: 20_000 })
    expect(log.filter(l => l.includes('/contents/kitaplar/') && l.includes('DELETE')).length).toBe(1)
  } finally { console.log(log.join('\n')); await pcCtx.close(); await telCtx.close() }
})
