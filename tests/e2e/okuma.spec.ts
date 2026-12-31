import { expect, test, type Page } from '@playwright/test'
import { add, bars, bookFrame, connect, epub, FakeGitHub, fakeVoice, mobi, open, pdf, pos, select } from './araclar'

const phone = (p: Page) => p.viewportSize()!.width < 1000
const errors: string[] = []
test.beforeEach(async ({ page }) => { errors.length = 0; page.on('pageerror', e => errors.push(String(e))); await page.goto('/') })
test.afterEach(() => { expect(errors).toEqual([]) })
const tool = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const showNotes = async (p: Page) => { if (phone(p)) await tool(p, 'Notlar').click() }

test('kitap eklenir, okunur ve kaldığı yerden açılır', async ({ page }) => {
  await expect(page.getByText('Henüz kitabın yok')).toBeVisible()
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await expect(page.getByRole('link', { name: /Issız Ağaç/ })).toContainText('Yeni')
  await open(page, /Issız Ağaç/)
  expect(await pos(page)).toBeUndefined()
  for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(350) }
  await page.waitForTimeout(900)
  const a = await pos(page)
  expect(a.fraction).toBeGreaterThan(0)
  await bars(page)
  await page.getByRole('link', { name: /Kitaplarım/ }).click()
  await expect(page.getByRole('link', { name: /Issız Ağaç/ })).toContainText('%')
  await open(page, /Issız Ağaç/)
  await page.waitForTimeout(900)
  const b = await pos(page)
  expect(b.loc).toBe(a.loc)
  expect(b.at).toBe(a.at) // açmak, okumak sayılmaz
})

test('altı çizilir, not eklenir, dışa aktarılır ve silinir', async ({ page }) => {
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  const text = await select(page)
  await page.getByRole('button', { name: 'Mavi ile çiz' }).click()
  await showNotes(page)
  await expect(page.locator('.notlar .alinti')).toHaveText(text)
  await page.getByRole('button', { name: 'Not ekle' }).click()
  await page.getByLabel('Not', { exact: true }).fill('Benim notum')
  await page.getByRole('button', { name: 'Notu kaydet' }).click()
  await expect(page.locator('.notlar .notu')).toHaveText('Benim notum')
  if (!phone(page)) {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Notları dışa aktar' }).click()])
    expect(d.suggestedFilename()).toBe('Issız Ağaç notları.md')
  }
  await page.reload()
  await expect(page.locator('.bekle')).toHaveCount(0)
  await page.waitForTimeout(700)
  // Çizginin üstüne dokununca düzenleme açılır.
  const at = await bookFrame(page).evaluate(t => {
    const p = [...document.querySelectorAll('p')].find(p => p.textContent!.startsWith(t))!
    const r = document.createRange(); r.setStart(p.firstChild!, 0); r.setEnd(p.firstChild!, 10)
    const b = r.getBoundingClientRect(), f = frameElement!.getBoundingClientRect()
    return { x: b.x + f.x + b.width / 2, y: b.y + f.y + b.height / 2 }
  }, text)
  await page.mouse.click(at.x, at.y)
  await expect(page.getByRole('dialog', { name: 'Çizgiyi düzenle' })).toContainText('Benim notum')
  await page.getByRole('button', { name: 'Çizgiyi sil' }).click()
  await showNotes(page)
  await expect(page.getByText('Henüz not yok.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Geri al' }).click()
  await expect(page.locator('.notlar .alinti')).toHaveText(text)
})

test('yer imi, içindekiler ve arama', async ({ page }) => {
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  if (phone(page)) await tool(page, 'İçindekiler').click()
  await tool(page, 'Bölüm 3').click()
  await expect(page.locator('.toc [aria-current]').or(page.locator('.ust h1')).first()).toBeVisible()
  await page.waitForTimeout(700)
  expect((await pos(page)).label).toBe('Bölüm 3')
  await page.getByRole('button', { name: 'Yer imi ekle' }).click()
  await expect(page.getByRole('button', { name: 'Yer imini kaldır' })).toBeVisible()
  await tool(page, 'Ara').click()
  await page.getByLabel('Aranacak metin').fill('ISSIZDI')
  await page.locator('.araform button').click()
  await expect(page.getByText(/\d+ sonuç/)).toBeVisible()
  await expect(page.locator('.sonuclar b').first()).toHaveText('ıssızdı')
  await page.locator('.sonuclar button').first().click()
  await page.waitForTimeout(900)
  expect((await pos(page)).label).toBe('Bölüm 1')
})

test('sesli okuma cümle cümle ilerler, bölüm geçer, duraklar', async ({ page }) => {
  await fakeVoice(page)
  await page.reload()
  await add(page, 'a.epub', epub({ paras: 1, chapters: 3 }), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  await tool(page, 'Dinle').click()
  await expect(page.getByRole('button', { name: 'Duraklat' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as any).said.length)).toBeGreaterThan(6)
  const said: string[] = await page.evaluate(() => (window as any).said)
  expect(said.slice(0, 7)).toEqual(['Bölüm 1', 'Bölüm 1 paragraf 1 burada başlar.', 'Işığın değdiği yaşlı ağaç, sıcak bir öğleden sonra ıssızdı.', 'Köpek gölgede uyuyor, çocuklar uzaktan bağırıyordu.', 'Hiç kimse şaşırmadı.', 'Bölüm 2', 'Bölüm 2 paragraf 1 burada başlar.'])
  await page.getByRole('button', { name: 'Duraklat' }).click()
  const n = await page.evaluate(() => (window as any).said.length)
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => (window as any).said.length)).toBe(n)
  await page.getByRole('button', { name: 'Devam et' }).click()
  await expect(page.locator('.sescubugu')).toHaveCount(0, { timeout: 15_000 }) // kitap bitince kapanır
})

test('Türkçe ses yoksa ne yapılacağı söylenir', async ({ page }) => {
  await fakeVoice(page, ['en-US'])
  await page.reload()
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  await tool(page, 'Dinle').click()
  await expect(page.getByText(/Türkçe konuşma sesi yok/)).toBeVisible()
})

test('ses motoru yanıt vermezse takılı kalmaz', async ({ page }) => {
  await fakeVoice(page)
  await page.addInitScript(() => { speechSynthesis.speak = () => {} })
  await page.reload()
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  await tool(page, 'Dinle').click()
  await expect(page.getByRole('button', { name: 'Hazırlanıyor' })).toBeVisible()
  await expect(page.getByText(/Ses çalınamadı/)).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.sescubugu')).toHaveCount(0)
})

test('ayarlar uygulanır ve yeri bozmaz', async ({ page }) => {
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(1200)
  const a = await pos(page)
  await bars(page)
  await tool(page, 'Yazı').click()
  await tool(page, 'Gece').click()
  await page.getByLabel('Yazı boyutu').fill('28')
  await tool(page, 'Kaydır').click()
  await page.waitForTimeout(1500)
  expect(await bookFrame(page).evaluate(() => getComputedStyle(document.querySelector('p')!).fontSize)).toBe('28px')
  expect(await bookFrame(page).evaluate(() => getComputedStyle(document.querySelector('p')!).fontFamily)).toContain('Atkinson')
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.okuma')!).backgroundColor)).toBe('rgb(0, 0, 0)')
  expect((await pos(page)).at).toBe(a.at)
})

test('PDF açılır, çizilir, aranır, dinlenir ve yerini korur', async ({ page }) => {
  await fakeVoice(page)
  await page.reload()
  await add(page, 'd.pdf', await pdf(), /Deneme PDF/)
  await open(page, /Deneme PDF/)
  await expect(page.locator('.konum span')).toContainText('1 / 12')
  await expect(page.locator('.pdf-page[data-n="1"] .textLayer span').first()).toBeAttached()
  await page.evaluate(() => {
    const s = [...document.querySelectorAll('.pdf-page[data-n="1"] .textLayer span')].find(x => x.textContent!.includes('paragraf 1'))!
    const r = document.createRange(); r.selectNodeContents(s); getSelection()!.removeAllRanges(); getSelection()!.addRange(r)
  })
  await page.getByRole('button', { name: 'Altın ile çiz' }).click()
  await expect(page.locator('.pdf-page[data-n="1"] .cizgi').first()).toBeAttached()
  await tool(page, 'Ara').click()
  await page.getByLabel('Aranacak metin').fill('BÖLÜM 9 paragraf 2')
  await page.locator('.araform button').click()
  await expect(page.locator('.sonuclar button')).toHaveCount(1)
  await page.locator('.sonuclar button').click()
  await expect(page.locator('.konum span')).toContainText('9 / 12')
  await page.waitForTimeout(900)
  const a = await pos(page)
  expect(a.loc).toMatch(/^pdf:9:/)
  await tool(page, 'Dinle').click().catch(() => {})
  await expect.poll(() => page.evaluate(() => (window as any).said.length)).toBeGreaterThan(2)
  expect(await page.evaluate(() => (window as any).said.join(' '))).toMatch(/Bölüm 9/)
  await page.getByRole('button', { name: 'Dinlemeyi kapat' }).click()
  await page.waitForTimeout(900)
  const b = await pos(page)
  await page.reload()
  await expect(page.locator('.bekle')).toHaveCount(0)
  await page.waitForTimeout(1500)
  expect(await pos(page)).toEqual(b)
  await expect(page.locator('.konum span')).toContainText(`${b.loc.split(':')[1]} / 12`)
})

test('TXT açılır, kilitli ve bozuk dosya anlatılır', async ({ page }) => {
  await add(page, 'Eski Defter.txt', Buffer.from('Bölüm 1\n\nMerhaba dünya.\n\nBölüm 2\n\nSon.'), /Eski Defter/)
  await page.getByTestId('dosya').setInputFiles({ name: 'k.epub', mimeType: '', buffer: epub({ files: { 'META-INF/rights.xml': '<r/>' } }) })
  await expect(page.getByText(/kopya korumalı \(DRM\)/)).toBeVisible()
  await page.getByTestId('dosya').setInputFiles({ name: 'b.epub', mimeType: '', buffer: Buffer.from('bozuk') })
  await expect(page.getByText(/okunamadı/)).toBeVisible()
  await open(page, /Eski Defter/)
  expect(await bookFrame(page).evaluate(() => document.body.textContent)).toContain('Merhaba dünya.')
})

test('MOBI ve FB2 açılır, çizgi ve yer korunur', async ({ page }) => {
  const fb2 = `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><author><first-name>Fb</first-name><last-name>Yazar</last-name></author><book-title>Fb Kitabı</book-title><lang>tr</lang></title-info></description><body><section><title><p>Bir</p></title><p>Merhaba dünya.</p></section></body></FictionBook>`
  await add(page, 'f.fb2', Buffer.from(fb2), /Fb Kitabı/)
  await open(page, /Fb Kitabı/)
  expect(await bookFrame(page).evaluate(() => document.body.textContent)).toContain('Merhaba dünya.')
  await page.goto('/#/')
  await add(page, 'm.mobi', mobi('Mobi Kitabı'), /Mobi Kitabı.*Mobi Yazarı/)
  await open(page, /Mobi Kitabı/)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(350) }
  const text = await select(page)
  await page.getByRole('button', { name: 'Altın ile çiz' }).click()
  await page.waitForTimeout(900)
  const a = await pos(page)
  await page.reload()
  await expect(page.locator('.bekle')).toHaveCount(0)
  await showNotes(page)
  await expect(page.locator('.notlar .alinti')).toHaveText(text)
  expect((await pos(page)).loc).toBe(a.loc)
})

test('dokunma ve fareyle seçim', async ({ page }) => {
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  const box = (await page.getByTestId('metin').boundingBox())!
  const tap = async (fx: number) => { const x = box.x + box.width * fx, y = box.y + box.height * .55; phone(page) ? await page.touchscreen.tap(x, y) : await page.mouse.click(x, y); await page.waitForTimeout(700) }
  if (phone(page)) {
    await expect(page.locator('.okuma')).toHaveClass(/acik/)
    await tap(.5); await expect(page.locator('.okuma')).not.toHaveClass(/acik/)
    await tap(.5); await expect(page.locator('.okuma')).toHaveClass(/acik/)
    await tap(.95); await expect(page.locator('.okuma')).not.toHaveClass(/acik/) // ilk dokunuş yalnızca çubukları kapatır
    expect(await pos(page)).toBeUndefined()
  }
  await tap(.95)
  const one = (await pos(page)).fraction
  await tap(.95)
  const two = (await pos(page)).fraction
  expect(two).toBeGreaterThan(one)
  await tap(.05)
  expect((await pos(page)).fraction).toBeCloseTo(one, 5)
  if (phone(page)) return
  await page.mouse.move(box.x + 120, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 330, box.y + 200, { steps: 8 }); await page.mouse.up()
  await expect(page.getByRole('dialog', { name: 'Seçilen metin' })).toBeVisible()
  await page.waitForTimeout(700)
  expect((await pos(page)).fraction).toBeCloseTo(one, 5) // seçmek sayfa çevirmez
})

test('kitabın içindeki komutlar çalışmaz', async ({ page }) => {
  const kotu = `<script>parent.document.title='ele geçti';fetch('https://example.com/?x')</script><img src="x" onerror="parent.document.title='ele geçti'"/><img src="https://example.com/izle.png"/>`
  const disari: string[] = []
  // Tarayıcının kuralla durdurduğu istek ağa çıkmaz; çıkan olursa burada görünür.
  page.on('requestfinished', r => { if (r.url().includes('example.com')) disari.push(r.url()) })
  page.on('requestfailed', r => { if (r.url().includes('example.com') && r.failure()?.errorText !== 'csp') disari.push(`${r.url()} ${r.failure()?.errorText}`) })
  await add(page, 'k.epub', epub({ title: 'Kötü Kitap', extra: kotu }), /Kötü Kitap/)
  await open(page, /Kötü Kitap/)
  await page.waitForTimeout(500)
  expect(await page.title()).toBe('Kötü Kitap')
  expect(disari).toEqual([])
})

test('internet olmadan açılır', async ({ page, context }) => {
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await context.setOffline(true)
  await page.reload()
  await open(page, /Issız Ağaç/)
  expect(await bookFrame(page).evaluate(() => document.body.textContent)).toContain('paragraf 1')
})

test('iki cihaz arasında kitap, not ve kaldığın yer eşitlenir', async ({ browser, page }, info) => {
  const gh = new FakeGitHub()
  await gh.attach(page.context())
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await connect(page, 'Bilgisayar')
  await expect(page.getByText('Son eşitleme', { exact: false })).toBeVisible()
  expect([...gh.files.keys()].some(k => /^kitaplar\/[a-f0-9]{16}\.epub$/.test(k))).toBe(true)

  const ctx2 = await browser.newContext({ ...info.project.use as object, baseURL: info.project.use.baseURL, serviceWorkers: 'block' })
  await gh.attach(ctx2)
  const p2 = await ctx2.newPage()
  await connect(p2, 'Telefon')
  await expect(p2.getByText('Son eşitleme', { exact: false })).toBeVisible()
  await p2.goto('/#/')

  // 1. Bilgisayarda oku ve çiz.
  await page.goto('/#/')
  await open(page, /Issız Ağaç/)
  if (phone(page)) await tool(page, 'İçindekiler').click()
  await tool(page, 'Bölüm 3').click()
  await page.waitForTimeout(1200)
  const text = await select(page)
  await page.getByRole('button', { name: 'Pembe ile çiz' }).click()
  await page.getByRole('link', { name: /Kitaplarım/ }).click()
  await expect.poll(() => [...gh.files.keys()].filter(k => k.includes('konum')).length).toBe(1)
  await page.waitForTimeout(1200)

  // 2. Telefonda aynı yerden açılır, çizgi de gelir.
  await open(p2, /Issız Ağaç/)
  await p2.waitForTimeout(1200)
  expect((await pos(p2)).label).toBe('Bölüm 3')
  expect((await pos(p2)).loc).toBe((await pos(page)).loc)
  await showNotes(p2)
  await expect(p2.locator('.notlar .alinti')).toHaveText(text)
  if (phone(p2)) await p2.getByRole('button', { name: 'Kapat' }).click()

  // 3. Telefon çevrimdışıyken ikisinde de ilerlenir; telefon bağlanınca sorar.
  await ctx2.setOffline(true)
  await p2.keyboard.press('ArrowRight'); await p2.waitForTimeout(1200)
  await open(page, /Issız Ağaç/)
  if (phone(page)) await tool(page, 'İçindekiler').click()
  await tool(page, 'Bölüm 5').click()
  await page.waitForTimeout(1200)
  await page.getByRole('link', { name: /Kitaplarım/ }).click()
  await page.waitForTimeout(1800)
  await ctx2.setOffline(false)
  const dlg = p2.getByRole('dialog', { name: 'Diğer cihazdaki yer' })
  await expect(dlg).toContainText('Bilgisayar cihazında daha ileridesin')
  await dlg.getByRole('button', { name: /noktasına git/ }).click()
  await p2.waitForTimeout(1500)
  expect((await pos(p2)).label).toBe('Bölüm 5')
  await expect(dlg).toHaveCount(0)

  // 4. Silinen kitap diğer cihazdan ve depodan da kalkar.
  await page.getByRole('button', { name: /seçenekleri/ }).click()
  await page.getByRole('button', { name: 'Kitabı sil' }).click()
  await expect.poll(() => [...gh.files.keys()].filter(k => k.startsWith('kitaplar/')).length).toBe(0)
  await bars(p2)
  await p2.getByRole('link', { name: /Kitaplarım/ }).click()
  await expect(p2.getByText('Henüz kitabın yok')).toBeVisible()
  await ctx2.close()
})

test('yavaş bağlantıda gelen yer, burada okunmuş sayılmaz', async ({ page, browser }, info) => {
  const gh = new FakeGitHub()
  await gh.attach(page.context())
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await connect(page, 'Bir')
  await expect(page.getByText('Son eşitleme', { exact: false })).toBeVisible()
  const c2 = await browser.newContext({ ...info.project.use as object, viewport: { width: 700, height: 900 }, baseURL: info.project.use.baseURL, serviceWorkers: 'block' })
  await gh.attach(c2)
  const p2 = await c2.newPage()
  await connect(p2, 'İki')
  await p2.goto('/#/')
  await open(p2, /Issız Ağaç/)
  const go = async (p: Page, n: string) => { if (p === p2 || phone(p)) await tool(p, 'İçindekiler').click(); await tool(p, n).click(); await p.waitForTimeout(1200) }
  await go(p2, 'Bölüm 2')
  await p2.getByRole('link', { name: /Kitaplarım/ }).click()
  await p2.waitForTimeout(1200)
  await page.goto('/#/')
  await open(page, /Issız Ağaç/); await page.waitForTimeout(1200)
  await page.getByRole('link', { name: /Kitaplarım/ }).click()
  await page.waitForTimeout(1200)
  await open(p2, /Issız Ağaç/); await go(p2, 'Bölüm 5')
  await p2.getByRole('link', { name: /Kitaplarım/ }).click()
  await p2.waitForTimeout(1200)
  gh.delay = 1100
  await open(page, /Issız Ağaç/)
  await expect(page.getByText(/İki cihazında kaldığın yer(e geçildi|den açıldı)/)).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(4000)
  const a = await pos(page), b = await pos(p2)
  expect([a.label, a.loc, a.at]).toEqual(['Bölüm 5', b.loc, b.at])
  await c2.close()
})

test('yarım inen kitap kaydedilmez, sonra yeniden iner', async ({ page, browser }, info) => {
  const gh = new FakeGitHub()
  await gh.attach(page.context())
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await connect(page, 'Bir')
  await expect(page.getByText('Son eşitleme', { exact: false })).toBeVisible()
  const key = [...gh.files.keys()].find(k => k.startsWith('kitaplar/'))!, tam = gh.files.get(key)!.body
  gh.files.get(key)!.body = tam.subarray(0, 500)
  const c2 = await browser.newContext({ baseURL: info.project.use.baseURL, serviceWorkers: 'block' })
  await gh.attach(c2)
  const p2 = await c2.newPage()
  await connect(p2, 'İki')
  await expect(p2.getByText('Kitap eksik indi', { exact: false }).first()).toBeVisible()
  gh.files.get(key)!.body = tam
  await p2.goto('/#/')
  await open(p2, /Issız Ağaç/)
  expect(await bookFrame(p2).evaluate(() => document.body.textContent)).toContain('paragraf 1')
  await c2.close()
})

test('herkese açık depo ve yanlış anahtar reddedilir', async ({ page }) => {
  const gh = new FakeGitHub()
  gh.isPrivate = false
  await gh.attach(page.context())
  await connect(page, 'X')
  await expect(page.getByRole('alert')).toContainText('herkese açık')
  await page.getByLabel('Erişim anahtarı').fill('yanlis')
  await page.getByRole('button', { name: 'Eşitlemeyi aç' }).click()
  await expect(page.getByRole('alert')).toContainText('geçersiz')
  expect(gh.files.size).toBe(0)
})
