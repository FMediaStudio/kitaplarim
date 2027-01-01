import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test'
import { add, bigPdf, bookFrame, connect, epub, FakeGitHub, fakeVoice, open, pdf, pos, select, turn } from './araclar'

const phone = (p: Page) => p.viewportSize()!.width < 1000
const tool = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const home = async (p: Page) => { await p.goto('/#/'); await expect(p.getByRole('heading', { name: 'Kitaplarım' })).toBeVisible() }
const chapter = async (p: Page, n: number) => {
  if (phone(p)) await tool(p, 'İçindekiler').click()
  await tool(p, `Bölüm ${n}`).click()
}
/** Eşitlemeyi başlatır ve bitmesini bekler. */
const sync = async (p: Page) => {
  await p.goto('/#/esitleme')
  await tool(p, 'Şimdi eşitle').click()
  await p.waitForTimeout(300)
  await expect(p.getByText('Son eşitleme', { exact: false })).toBeVisible()
  await expect(tool(p, 'Şimdi eşitle')).toBeEnabled()
}
/** GitHub'a erişimi keser; uygulamanın kendi dosyaları açılmaya devam eder. */
const cut = (p: Page, on: boolean) => on ? p.route('https://api.github.com/**', r => r.abort()) : p.unroute('https://api.github.com/**')
const rows = (p: Page, store: string) => p.evaluate(s => new Promise<any[]>(ok => {
  const r = indexedDB.open('kitaplarim')
  r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { r.result.close(); ok(q.result) } }
}), store)
async function device(browser: Browser, info: TestInfo, gh: FakeGitHub, name: string, clock = 0) {
  const c = await browser.newContext({ ...info.project.use as object, baseURL: info.project.use.baseURL, serviceWorkers: 'block' })
  await gh.attach(c)
  if (clock) await c.addInitScript(ms => { const now = Date.now; Date.now = () => now() + ms }, clock)
  const p = await c.newPage()
  await connect(p, name)
  await expect(p.getByText('Son eşitleme', { exact: false })).toBeVisible()
  return p
}
/** Kitabı açıp bölüme gider, kaydedilmesini bekler, kitaplığa döner. */
const readTo = async (p: Page, n: number) => {
  await home(p); await open(p, /Issız Ağaç/); await chapter(p, n)
  await expect.poll(async () => (await pos(p))?.label).toBe(`Bölüm ${n}`)
  await home(p)
}
const note = async (p: Page, text: string) => {
  await p.getByRole('button', { name: /^Not(u düzenle| ekle)$/ }).first().click()
  await p.getByRole('textbox', { name: 'Notun' }).fill(text)
}

for (const [ad, saat] of [['saatler doğru', 0], ['bir cihazın saati bir gün ileri', 864e5]] as const)
  test(`habersiz okunan iki yer kaybolmaz, yanıt kalıcıdır (${ad})`, async ({ browser }, info) => {
    const gh = new FakeGitHub(), a = await device(browser, info, gh, 'Bir', saat)
    await home(a); await add(a, 'a.epub', epub(), /Issız Ağaç/)
    await readTo(a, 2); await sync(a)
    const b = await device(browser, info, gh, 'İki')
    // B, A'nın yerini alıp ilerletir: saat farkına rağmen A sormadan B'nin yerine geçer.
    await readTo(b, 3); await sync(b); await sync(a)
    expect((await pos(a)).label).toBe('Bölüm 3')
    // İkisi de birbirinden habersiz ilerler ve sırayla gönderir.
    await cut(b, true)
    await readTo(b, 4)
    await readTo(a, 5); await sync(a)
    await cut(b, false)
    await sync(b); await sync(a)
    expect([(await pos(a)).label, (await pos(b)).label]).toEqual(['Bölüm 5', 'Bölüm 4'])
    await home(b); await open(b, /Issız Ağaç/)
    // Geri: karar ertelenir, kitaptan çıkılmaz, soru sonra yeniden gelir.
    await expect(b.getByRole('dialog', { name: 'Diğer cihazdaki yer' })).toBeVisible()
    await b.goBack()
    await expect(b.getByRole('dialog', { name: 'Diğer cihazdaki yer' })).toHaveCount(0)
    await expect(b.getByTestId('metin')).toBeVisible()
    await b.evaluate(() => dispatchEvent(new Event('online')))
    await b.waitForTimeout(1500)
    await expect(b.getByRole('dialog', { name: 'Diğer cihazdaki yer' })).toHaveCount(0)
    await home(b); await open(b, /Issız Ağaç/)
    await b.getByRole('dialog', { name: 'Diğer cihazdaki yer' }).getByRole('button', { name: /noktasına git/ }).click()
    await expect.poll(async () => (await pos(b)).label).toBe('Bölüm 5')
    await sync(b); await sync(a); await sync(b)
    expect([(await pos(a)).label, (await pos(b)).label]).toEqual(['Bölüm 5', 'Bölüm 5'])
    await home(a); await open(a, /Issız Ağaç/)
    await expect(a.getByRole('dialog', { name: 'Diğer cihazdaki yer' })).toHaveCount(0)
  })

test('aynı nota habersiz yazılan iki metin de kalır; silinen kitaptaki yeni not kitabı geri getirir', async ({ browser }, info) => {
  const gh = new FakeGitHub(), a = await device(browser, info, gh, 'Bir', 36e5)
  await home(a); await add(a, 'a.epub', epub(), /Issız Ağaç/)
  await open(a, /Issız Ağaç/); await select(a)
  await a.getByRole('button', { name: 'Mavi ile çiz' }).click()
  await sync(a)
  const b = await device(browser, info, gh, 'İki')
  const write = async (p: Page, text: string) => {
    await home(p); await open(p, /Issız Ağaç/)
    if (phone(p)) await tool(p, 'Notlar').click()
    await p.getByRole('button', { name: 'Not ekle' }).click()
    await p.getByLabel('Not', { exact: true }).fill(text)
    await tool(p, 'Notu kaydet').click()
    await expect.poll(async () => (await rows(p, 'marks'))[0].note).toContain(text)
  }
  await cut(a, true); await cut(b, true)
  await write(a, 'evde yazdım'); await write(b, 'okulda yazdım')
  await cut(a, false); await cut(b, false)
  await sync(a); await sync(b); await sync(a); await sync(b)
  const [x, y] = [(await rows(a, 'marks'))[0], (await rows(b, 'marks'))[0]]
  expect(x.note).toContain('evde yazdım'); expect(x.note).toContain('okulda yazdım'); expect(y.note).toBe(x.note)
  // A kitabı siler; B bundan habersiz yeni bir çizgi çeker.
  await cut(b, true)
  await home(b); await open(b, /Issız Ağaç/); await chapter(b, 4); await b.waitForTimeout(700); await select(b)
  await b.getByRole('button', { name: 'Pembe ile çiz' }).click()
  await home(a); await a.getByRole('button', { name: /seçenekleri/ }).click(); await tool(a, 'Kitabı sil').click()
  await sync(a)
  await cut(b, false)
  await sync(b); await sync(a)
  for (const p of [a, b]) {
    expect((await rows(p, 'files')).length).toBe(1)
    expect((await rows(p, 'marks')).filter(m => !m.deleted).map(m => m.color)).toEqual(['pembe'])
  }
})

test('silinip yeniden eklenen kitap, saati ileri cihaz yüzünden silinmez', async ({ browser }, info) => {
  const gh = new FakeGitHub(), a = await device(browser, info, gh, 'Bir', 36e5), kitap = epub()
  await home(a); await add(a, 'a.epub', kitap, /Issız Ağaç/); await sync(a)
  const b = await device(browser, info, gh, 'İki')
  await home(a); await a.getByRole('button', { name: /seçenekleri/ }).click(); await tool(a, 'Kitabı sil').click()
  await sync(a); await sync(b)
  await home(b); await expect(b.getByText('Henüz kitabın yok')).toBeVisible()
  await add(b, 'a.epub', kitap, /Issız Ağaç/)
  await sync(b); await sync(a); await sync(b); await sync(a)
  for (const p of [a, b]) expect((await rows(p, 'files')).length).toBe(1)
  expect([...gh.files.keys()].filter(k => k.startsWith('kitaplar/')).length).toBe(1)
})

test('aynı metin dosyası iki cihazda aynı kitaptır; bozuk tek kitap diğerlerini durdurmaz', async ({ browser }, info) => {
  const gh = new FakeGitHub(), a = await device(browser, info, gh, 'Bir'), txt = Buffer.from('Merhaba dünya.\n\nİkinci paragraf.')
  await cut(a, true)
  await home(a); await add(a, 'kitap.txt', txt, /kitap/)
  for (const n of [1, 2, 3]) await add(a, `${n}.epub`, epub({ title: `Kitap ${n}`, paras: 3 }), new RegExp(`Kitap ${n}`))
  const b = await device(browser, info, gh, 'İki')
  await home(b); await add(b, 'kitap (1) uzunca.txt', txt, /uzunca/); await sync(b)
  let once = ''
  gh.boz = (m, k) => m === 'PUT' && k.includes('kitaplar/') && (once ||= k) === k ? 422 : undefined
  await cut(a, false)
  await a.goto('/#/esitleme'); await tool(a, 'Şimdi eşitle').click()
  await expect(a.getByText(/Kaydedilemedi/)).toBeVisible({ timeout: 20_000 })
  expect([...gh.files.keys()].filter(k => k.startsWith('kitaplar/')).length).toBe(3)
  gh.boz = () => undefined
  await sync(a)
  const c = await device(browser, info, gh, 'Üç')
  await expect.poll(async () => (await rows(c, 'files')).length).toBe(4)
})

test('yazı ayarından hemen sonra ve sayfa yenilenirken yapılan ilerleme kaybolmaz', async ({ page }) => {
  await page.goto('/'); await add(page, 'a.epub', epub(), /Issız Ağaç/); await open(page, /Issız Ağaç/)
  await tool(page, phone(page) ? 'Yazı' : 'Yazı').click()
  await page.getByLabel('Yazı boyutu').fill('26')
  await tool(page, 'Kapat').click()
  await chapter(page, 4)
  await expect.poll(async () => (await pos(page))?.label).toBe('Bölüm 4')
  await page.waitForTimeout(800)
  await chapter(page, 5)
  await expect.poll(() => page.evaluate(() => JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith('yer:'))?.[1] ?? '{}').label ?? '')).toBe('Bölüm 5')
  await page.reload()
  await expect(page.locator('.bekle')).toHaveCount(0, { timeout: 15_000 })
  await expect.poll(async () => (await pos(page)).label).toBe('Bölüm 5')
})

test('yarım kalan not, pencere kapanınca saklanır', async ({ page }) => {
  await page.goto('/'); await add(page, 'a.epub', epub(), /Issız Ağaç/); await open(page, /Issız Ağaç/)
  await select(page); await note(page, 'yarım kalan düşünce')
  await page.getByRole('dialog', { name: 'Notun' }).getByRole('button', { name: 'Kapat' }).click()
  await expect.poll(async () => (await rows(page, 'marks'))[0].note).toBe('yarım kalan düşünce')
  await select(page).catch(() => {}); await page.waitForTimeout(500)
  await bookFrame(page).evaluate(() => getSelection()!.removeAllRanges()); await page.waitForTimeout(500)
  if (phone(page)) await tool(page, 'Notlar').click()
  await page.getByRole('button', { name: 'Düzenle' }).click()
  await page.getByLabel('Not', { exact: true }).fill('yarım kalan düşünce, devamı')
  await home(page)
  await expect.poll(async () => (await rows(page, 'marks'))[0].note).toBe('yarım kalan düşünce, devamı')
})

test('yanıt gelmeyen istek eşitlemeyi sonsuza kadar kilitlemez, hata sonrası kendiliğinden denenir', async ({ page }) => {
  const gh = new FakeGitHub()
  await gh.attach(page.context())
  await page.clock.install()
  await page.goto('/'); await connect(page, 'Bir')
  await expect(page.getByText('Son eşitleme', { exact: false })).toBeVisible()
  gh.boz = () => 500
  await tool(page, 'Şimdi eşitle').click()
  await expect(page.getByText(/Depo okunamadı/)).toBeVisible()
  gh.boz = () => undefined
  await page.clock.fastForward(70_000)
  await expect(page.getByText('Son eşitleme', { exact: false })).toBeVisible()
  await page.addInitScript(() => { const t = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = ms => t(Math.min(ms, 1500)) })
  await page.reload()
  await expect(page.getByText('Son eşitleme', { exact: false })).toBeVisible()
  gh.boz = () => 'asili'
  await tool(page, 'Şimdi eşitle').click()
  await expect(page.getByText(/ulaşılamadı/)).toBeVisible()
})

test('kayıt yapılamazsa kullanıcıya söylenir', async ({ page, browser }, info) => {
  await page.goto('/'); await add(page, 'a.epub', epub(), /Issız Ağaç/); await open(page, /Issız Ağaç/)
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('dolu', 'QuotaExceededError') } })
  await select(page); await page.getByRole('button', { name: 'Mavi ile çiz' }).click()
  await expect(page.getByText(/Kaydedilemedi/)).toBeVisible()
  const c = await browser.newContext({ baseURL: info.project.use.baseURL, serviceWorkers: 'block' })
  await c.addInitScript(() => {
    IDBFactory.prototype.open = () => { throw new DOMException('kapalı', 'SecurityError') }
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('kapalı', 'SecurityError') } })
  })
  const p = await c.newPage()
  await p.goto('/')
  await expect(p.getByText('Kitaplığın açılamadı')).toBeVisible()
  await c.close()
})

test('bölüm yüklenirken duraklatıp sürdürmek ya da ileri almak bölüm atlatmaz', async ({ page }) => {
  await fakeVoice(page)
  await page.goto('/'); await add(page, 'a.epub', epub({ chapters: 6, paras: 1 }), /Issız Ağaç/); await open(page, /Issız Ağaç/)
  await tool(page, 'Dinle').click()
  await expect.poll(() => page.evaluate(() => (window as any).said.length)).toBeGreaterThan(0)
  for (let i = 0; i < 40; i++) {
    const b = page.getByRole('button', { name: /^(Duraklat|Hazırlanıyor|Devam et)$/ })
    if (!await b.count()) break
    if (i % 3 === 2) await page.getByRole('button', { name: 'Sonraki cümle' }).click({ timeout: 500 }).catch(() => {})
    else await b.click({ timeout: 500 }).catch(() => {})
    await page.waitForTimeout(40)
  }
  if (await tool(page, 'Devam et').count()) await tool(page, 'Devam et').click()
  await expect(page.locator('.sescubugu')).toHaveCount(0, { timeout: 25_000 })
  const said: string[] = await page.evaluate(() => (window as any).said)
  const order = [...new Set(said.map(s => s.match(/Bölüm (\d)/)?.[1]).filter(Boolean))]
  expect(order).toEqual(['1', '2', '3', '4', '5', '6'])
})

test('kitap iki sekmede açıkken diğer cihazın yeri sessizce ezilmez', async ({ browser }, info) => {
  const gh = new FakeGitHub(), a = await device(browser, info, gh, 'Bilgisayar')
  await home(a); await add(a, 'a.epub', epub(), /Issız Ağaç/); await readTo(a, 2); await sync(a)
  const tel = await device(browser, info, gh, 'Telefon')
  await home(a); await open(a, /Issız Ağaç/)
  const sekme2 = await a.context().newPage()
  await sekme2.goto('/#/esitleme')
  await readTo(tel, 5); await sync(tel)
  // Birinci sekme eşitlenemezken ikinci sekme telefonun yerini kaydeder.
  await cut(a, true)
  await sync(sekme2)
  expect((await pos(a)).label).toBe('Bölüm 5')
  await turn(a); await a.waitForTimeout(1200)
  await cut(a, false)
  await a.evaluate(() => dispatchEvent(new Event('online')))
  await expect(a.getByRole('dialog', { name: 'Diğer cihazdaki yer' })).toContainText('Bölüm 5')
  await sync(sekme2); await sync(tel)
  expect((await pos(tel)).label).toBe('Bölüm 5')
})

test('yazılmakta olan not, kitap diğer cihazda silinse de kaybolmaz', async ({ browser }, info) => {
  const gh = new FakeGitHub(), a = await device(browser, info, gh, 'Bir')
  await home(a); await add(a, 'a.epub', epub(), /Issız Ağaç/); await sync(a)
  const b = await device(browser, info, gh, 'İki')
  await home(b); await open(b, /Issız Ağaç/); await select(b); await b.getByRole('button', { name: 'Mavi ile çiz' }).click()
  await sync(b); await sync(a) // çizgiyi iki cihaz da biliyor
  await home(b); await open(b, /Issız Ağaç/)
  if (phone(b)) await tool(b, 'Notlar').click()
  await tool(b, 'Not ekle').click()
  await b.getByLabel('Not', { exact: true }).fill('tam yazarken')
  await home(a); await a.getByRole('button', { name: /seçenekleri/ }).click(); await tool(a, 'Kitabı sil').click(); await sync(a)
  await b.evaluate(() => dispatchEvent(new Event('online')))
  await expect(b.getByText(/geri getirildi/)).toBeVisible()
  await sync(b); await sync(a)
  for (const p of [a, b]) {
    expect((await rows(p, 'marks')).filter(m => !m.deleted).map(m => m.note)).toEqual(['tam yazarken'])
    expect((await rows(p, 'files')).length).toBe(1)
  }
})

test('geç yüklenen yazı tipi ve pencere değişikliği okuma sayılmaz', async ({ page }) => {
  await page.goto('/'); await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await readTo(page, 3)
  const ilk = await pos(page)
  await page.context().route('**/fonts/**', async r => { await new Promise(k => setTimeout(k, 1500)); await r.continue() })
  await page.reload(); await open(page, /Issız Ağaç/)
  await page.waitForTimeout(2500)
  const v = page.viewportSize()!
  await page.setViewportSize({ width: v.width - 60, height: v.height - 80 }); await page.waitForTimeout(1200)
  await page.setViewportSize(v); await page.waitForTimeout(1200)
  expect(await pos(page)).toEqual(ilk)
})

test('Kaydır görünümünde ilk kaydırma da kaydedilir', async ({ page }) => {
  await page.goto('/'); await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  await tool(page, 'Yazı').click()
  await tool(page, 'Kaydır').click()
  await page.waitForTimeout(500)
  await home(page); await open(page, /Issız Ağaç/); await page.waitForTimeout(800)
  const v = page.viewportSize()!
  await page.mouse.move(v.width / 2, v.height / 2)
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 60); await page.waitForTimeout(40) }
  await page.waitForTimeout(1200)
  expect((await pos(page))?.fraction).toBeGreaterThan(0)
  const at = await page.getByLabel('Kitaptaki yer').inputValue()
  await home(page); await open(page, /Issız Ağaç/); await page.waitForTimeout(600)
  expect(Math.abs(+await page.getByLabel('Kitaptaki yer').inputValue() - +at)).toBeLessThan(15)
})

test('kaydırma çubuğu basılı beklense de varılan yer kaydedilir', async ({ page }) => {
  await page.goto('/'); await add(page, 'd.pdf', await pdf(), /Deneme PDF/)
  await page.getByRole('link', { name: /Deneme PDF/ }).click(); await page.waitForTimeout(1500)
  await page.locator('.pdf').evaluate(e => e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  await page.locator('.pdf').evaluate(e => { e.scrollTop = e.scrollHeight * .15 })
  await page.waitForTimeout(6500)
  await page.locator('.pdf').evaluate(e => { e.scrollTop = e.scrollHeight * .5 })
  await page.waitForTimeout(1200)
  expect((await pos(page))?.fraction).toBeGreaterThan(.3)
})

test('sonuna kadar dinlenen kitap son sayfasında açılır', async ({ page }) => {
  await fakeVoice(page); await page.goto('/')
  await add(page, 'a.epub', epub({ chapters: 2, paras: 6 }), /Issız Ağaç/); await open(page, /Issız Ağaç/)
  await tool(page, 'Dinle').click()
  await expect(page.locator('.sescubugu')).toBeVisible()
  await expect(page.locator('.sescubugu')).toHaveCount(0, { timeout: 30_000 })
  await page.waitForTimeout(1200)
  await expect(page.getByLabel('Kitaptaki yer')).toHaveValue('1000')
  await home(page); await open(page, /Issız Ağaç/)
  await expect(page.getByLabel('Kitaptaki yer')).toHaveValue('1000')
})

test('çok yavaş açılan bölüme atlanınca varılan yer kaydedilir', async ({ page }) => {
  // Sayfanın saati bölüm yüklenirken ileri alınır: yükleme 5 saniyeden uzun sürmüş gibi olur.
  await page.addInitScript(() => {
    const now = performance.now.bind(performance)
    let ek = 0
    performance.now = () => now() + ek
    ;(window as any).yavasla = () => { ek += 7000 }
  })
  await page.goto('/'); await add(page, 'a.epub', epub(), /Issız Ağaç/); await open(page, /Issız Ağaç/)
  await page.waitForTimeout(600)
  const ilk = +await page.getByLabel('Kitaptaki yer').inputValue()
  await page.getByLabel('Kitaptaki yer').evaluate((e: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e, '700')
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }))
    ;(window as any).yavasla()
  })
  await page.waitForTimeout(1500)
  const at = +await page.getByLabel('Kitaptaki yer').inputValue()
  expect(at).toBeGreaterThan(ilk + 300)
  expect(Math.abs((await pos(page)).fraction * 1000 - at)).toBeLessThan(2)
})

test('büyük kitap parçalarla gider, yarıda kalan yükleme sürer, diğer cihazda açılır, silinince parçalar da silinir', async ({ browser }, info) => {
  const gh = new FakeGitHub(), a = await device(browser, info, gh, 'Bilgisayar'), file = await bigPdf(24 * 1024 * 1024)
  let broken = true
  gh.boz = (m, k) => broken && m === 'PUT' && k.endsWith('.2-3') ? 500 : undefined
  await home(a); await add(a, 'buyuk.pdf', file, /Deneme PDF/)
  await expect(a.getByText('Eşitlenemedi', { exact: false })).toBeVisible({ timeout: 20_000 })
  const parts = () => [...gh.files.keys()].filter(k => k.startsWith('kitaplar/')).sort()
  expect(parts().map(k => k.slice(-4))).toEqual(['.1-3'])

  const b = await device(browser, info, gh, 'Telefon')
  gh.files.set('kayitlar/bbbbbbbb.kayit.json', { sha: 'x', body: Buffer.from(JSON.stringify({ v: 1, device: 'Üçüncü', marks: [], books: [{ id: 'f'.repeat(16), title: 'Dev Kitap', author: '', format: 'pdf', size: 3e8, lang: '', addedAt: 1, updatedAt: 1, seen: { bbbbbbbb: 1 } }] })) })
  await sync(b); await home(b)
  await b.getByRole('link', { name: /Deneme PDF/ }).click()
  await expect(b.getByText('hâlâ yükleniyor (1 / 3)', { exact: false })).toBeVisible()
  await home(b)
  await expect(b.getByText('100 MB’tan büyük, eşitlenmiyor')).toBeVisible()
  await b.getByRole('link', { name: /Dev Kitap/ }).click()
  await expect(b.getByText('100 MB’tan büyük olduğu için eşitlenmiyor', { exact: false })).toBeVisible()

  broken = false
  const first = gh.log.filter(l => l.startsWith('PUT') && l.endsWith('.1-3')).length
  await sync(a)
  expect(parts().map(k => k.slice(-4))).toEqual(['.1-3', '.2-3', '.3-3'])
  expect(gh.log.filter(l => l.startsWith('PUT') && l.endsWith('.1-3')).length).toBe(first)
  expect(Buffer.concat(parts().map(k => gh.files.get(k)!.body)).equals(file)).toBe(true)
  await sync(b); await home(b); await open(b, /Deneme PDF/)
  await expect(b.locator('.pdf-page canvas').first()).toBeVisible()

  await home(a); await tool(a, 'Deneme PDF seçenekleri').click(); await tool(a, 'Kitabı sil').click()
  await expect.poll(parts, { timeout: 15_000 }).toEqual([])
})
