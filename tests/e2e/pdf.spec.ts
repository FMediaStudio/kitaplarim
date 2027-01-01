import { expect, test, type Page } from '@playwright/test'
import { add, fakeVoice, open, pdf, pos } from './araclar'

const tool = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const phone = (p: Page) => p.viewportSize()!.width < 1000
async function view(page: Page, name: 'Metin' | 'Özgün sayfa') {
  await bars2(page)
  await tool(page, 'Yazı').click()
  await page.getByRole('button', { name, exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
const bars2 = async (page: Page) => { if (phone(page) && !await page.locator('.okuma.acik').count()) await page.keyboard.press('Enter') }
const at = async (page: Page) => (await page.getByLabel('Kitaptaki yer').getAttribute('aria-valuetext'))!
const select = (page: Page, layer: string, n: number, from: string, to = from) => page.evaluate(([layer, n, from, to]) => {
  const root = document.querySelector(`.pdf-page[data-n="${n}"] ${layer}`)!, w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), t: Text[] = []
  while (w.nextNode()) t.push(w.currentNode as Text)
  const a = t.find(x => x.data.includes(from as string))!, b = t.slice(t.indexOf(a)).find(x => x.data.includes(to as string))!, r = document.createRange()
  r.setStart(a, a.data.indexOf(from as string)); r.setEnd(b, b.data.indexOf(to as string) + (to as string).length)
  getSelection()!.removeAllRanges(); getSelection()!.addRange(r)
}, [layer, n, from, to] as const)
const locs = (page: Page) => page.evaluate(() => new Promise<string[]>(ok => { const r = indexedDB.open('kitaplarim'); r.onsuccess = () => { const q = r.result.transaction('marks').objectStore('marks').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.map(m => m.loc + '|' + m.text)) } } }))

test.beforeEach(async ({ page }) => { await page.goto('/') })

test('metin görünümü: yazı ekrana göre dizilir, yer ve çizgiler iki görünümde ortaktır', async ({ page }) => {
  await add(page, 'd.pdf', await pdf(), /Deneme PDF/); await open(page, /Deneme PDF/)
  await expect(page.locator('.pdf-page[data-n="1"] .textLayer span').first()).toBeAttached()
  await select(page, '.textLayer', 1, 'paragraf 2', 'Hiç kimse')
  await page.getByRole('button', { name: 'Altın ile çiz' }).click()
  await expect(page.locator('.pdf-page[data-n="1"] .cizgi').first()).toBeAttached()
  await bars2(page)
  await page.getByLabel('Kitaptaki yer').fill('340')
  await expect.poll(() => at(page)).toBe('5 / 12')
  await page.waitForTimeout(800)
  await view(page, 'Metin')
  await expect(page.locator('.pdf-page[data-n="5"] .pdf-metin p').first()).toBeVisible()
  expect(await at(page)).toBe('5 / 12')
  const box = () => page.locator('.pdf').evaluate(e => ({ tasma: e.scrollWidth - e.clientWidth, boy: parseFloat(getComputedStyle(e.querySelector('.pdf-metin p:not(.baslik)')!).fontSize) }))
  expect((await box()).tasma).toBe(0)
  const once = (await box()).boy
  await bars2(page); await tool(page, 'Yazı').click()
  await page.getByLabel('Yazı boyutu').fill('30')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await box()).boy).toBe(30)
  expect(once).toBe(20)
  expect((await box()).tasma).toBe(0)
  expect(await at(page)).toBe('5 / 12')
  // Ekran dönünce ya da pencere daralınca da okunan yer kalır.
  const eski = page.viewportSize()!, yer = async () => (await page.getByLabel('Kitaptaki yer').inputValue())
  const y0 = +await yer()
  await page.setViewportSize({ width: eski.width - 80, height: eski.height - 60 }); await page.waitForTimeout(700)
  expect(Math.abs(+await yer() - y0)).toBeLessThan(12)
  await page.setViewportSize(eski); await page.waitForTimeout(700)
  expect(Math.abs(+await yer() - y0)).toBeLessThan(12)
  // Başa dönülünce özgün sayfada çizilen yer aynı kelimelerin altındadır.
  await page.keyboard.press('Home')
  const ilk = page.locator('.pdf-page[data-n="1"]')
  await expect(ilk.locator('.cizgi').first()).toBeAttached()
  const olc = (katman: string) => ilk.evaluate((e, katman) => {
    const w = document.createTreeWalker(e.querySelector(katman)!, NodeFilter.SHOW_TEXT); let n: Text, r = document.createRange()
    while ((n = w.nextNode() as Text)) if (n.data.includes('paragraf 2')) break
    r.setStart(n, n.data.indexOf('paragraf 2')); r.setEnd(n, n.data.indexOf('paragraf 2') + 8)
    const a = r.getBoundingClientRect(), c = [...e.querySelectorAll('.cizgi')].map(x => x.getBoundingClientRect())
    return { sol: Math.abs(c[0].left - a.left), alt: Math.abs(c[0].bottom - a.bottom), enBuyuk: Math.max(...c.map(x => x.height)) }
  }, katman)
  const alan = await olc('.pdf-metin')
  await page.screenshot({ path: `test-results/metin-${phone(page) ? 't' : 'b'}.png` })
  expect(alan.sol).toBeLessThan(2); expect(alan.alt).toBeLessThan(4); expect(alan.enBuyuk).toBeLessThan(20)
  // Metinde çizilen yer özgün sayfada da görünür.
  await select(page, '.pdf-metin', 1, 'paragraf 4')
  await page.getByRole('button', { name: 'Mavi ile çiz' }).click()
  await expect.poll(async () => (await locs(page)).length).toBe(2)
  for (const l of await locs(page)) expect(l).toMatch(/^pdf:1:\d+-\d+\|paragraf [24]/)
  const sayi = await ilk.locator('.cizgi').count()
  expect(sayi).toBeGreaterThan(1)
  await view(page, 'Özgün sayfa')
  await expect(ilk.locator('canvas')).toBeAttached()
  await expect.poll(() => ilk.locator('.cizgi').evaluateAll(v => new Set(v.map(x => (x as HTMLElement).style.background)).size)).toBe(2)
  const ozgun = await olc('.textLayer')
  expect(ozgun.sol).toBeLessThan(2); expect(ozgun.alt).toBeLessThan(3)
})

test('metin görünümü: arama, dinleme, geri gelince aynı yer', async ({ page }) => {
  await fakeVoice(page); await page.reload()
  await add(page, 'd.pdf', await pdf(), /Deneme PDF/); await open(page, /Deneme PDF/)
  await view(page, 'Metin')
  await bars2(page); await tool(page, 'Ara').click()
  await page.getByLabel('Aranacak metin').fill('BÖLÜM 9 paragraf 2')
  await page.locator('.araform button').click()
  await page.locator('.sonuclar button').first().click()
  await expect(page.locator('.pdf-page[data-n="9"] .bulunan').first()).toBeInViewport()
  await bars2(page); await tool(page, 'Dinle').click()
  await expect.poll(() => page.evaluate(() => (window as any).said.length)).toBeGreaterThan(2)
  expect(await page.evaluate(() => (window as any).said.join(' '))).toMatch(/Bölüm 9/)
  await page.getByRole('button', { name: 'Dinlemeyi kapat' }).click()
  await page.waitForTimeout(900)
  const b = await pos(page)
  await page.reload()
  await expect(page.locator('.bekle')).toHaveCount(0)
  await page.waitForTimeout(1500)
  expect(await pos(page)).toEqual(b)
  expect(await at(page)).toMatch(new RegExp(`^${b.loc.split(':')[1]} / 12$`))
  // Geriye kaydırırken yukarıdaki sayfalar yüklenince okunan satır zıplamaz.
  for (let i = 0; i < 12; i++) {
    const r = await page.locator('.pdf').evaluate(async e => {
      const y = e.getBoundingClientRect().top + 200, el = [...e.querySelectorAll('.pdf-metin p')].find(p => p.getBoundingClientRect().bottom > y)!
      const a = el.getBoundingClientRect().top
      e.scrollBy({ top: -150 })
      const gitti = el.getBoundingClientRect().top - a
      await new Promise(r => setTimeout(r, 200))
      return { fark: el.isConnected ? el.getBoundingClientRect().top - a - gitti : 0 }
    })
    expect(Math.abs(r.fark)).toBeLessThan(3)
  }
})

test('iki parmakla büyütme: parmakların arasındaki yer yerinde kalır, ayar saklanır', async ({ page, isMobile }) => {
  await add(page, 'd.pdf', await pdf(), /Deneme PDF/); await open(page, /Deneme PDF/)
  await bars2(page); await page.getByLabel('Kitaptaki yer').fill('340'); await page.waitForTimeout(600)
  if (phone(page)) await page.keyboard.press('Escape')
  const box = (await page.locator('.pdf').boundingBox())!, cx = Math.round(box.x + box.width * .6), cy = Math.round(box.y + box.height * .5)
  const nokta = () => page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y)!.closest<HTMLElement>('.pdf-page')!, b = e.getBoundingClientRect(); return { n: +e.dataset.n!, x: (x - b.left) / b.width, y: (y - b.top) / b.height, w: b.width } }, [cx, cy])
  const a = await nokta()
  const mobil = isMobile || await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (mobil) {
    const c = await page.context().newCDPSession(page)
    const t = (type: string, d: number) => c.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x: cx - d, y: cy, id: 0 }, { x: cx + d, y: cy, id: 1 }] })
    await t('touchStart', 40)
    for (const d of [50, 60, 70, 80]) await t('touchMove', d)
    await t('touchEnd', 0)
  } else {
    await page.mouse.move(cx, cy); await page.keyboard.down('Control')
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -46)
    await page.keyboard.up('Control')
  }
  await page.waitForTimeout(700)
  const b = await nokta()
  expect(b.w / a.w).toBeGreaterThan(1.8); expect(b.w / a.w).toBeLessThan(2.2)
  expect(b.n).toBe(a.n); expect(Math.abs(b.x - a.x)).toBeLessThan(.02); expect(Math.abs(b.y - a.y)).toBeLessThan(.02)
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.ayarlar ?? '{}').zoom)).toBeCloseTo(b.w / a.w, 1)
  // Çizim yeni boyda nettir ve sayfa boş kalmaz.
  await expect.poll(() => page.locator(`.pdf-page[data-n="${b.n}"] canvas`).evaluate((c: HTMLCanvasElement) => c.width / c.getBoundingClientRect().width)).toBeGreaterThan(.9)
  await expect(page.locator(`.pdf-page[data-n="${b.n}"] .textLayer span`).first()).toBeAttached()
  await bars2(page); await tool(page, 'Yazı').click()
  expect(+await page.getByLabel('Yakınlaştırma').inputValue()).toBeCloseTo(b.w / a.w, 0)
})

test('taranmış sayfa metin görünümünde resim olarak kalır', async ({ page }) => {
  const cizim = '0.2 0.3 0.6 rg 50 50 200 300 re f'
  const nesne = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Contents 4 0 R>>', `<</Length ${cizim.length}>>stream\n${cizim}\nendstream`]
  let s = '%PDF-1.4\n'
  const yer = nesne.map((n, i) => { const at = s.length; s += `${i + 1} 0 obj${n}endobj\n`; return at }), x = s.length
  s += `xref\n0 5\n0000000000 65535 f \n${yer.map(y => String(y).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 5/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`
  await add(page, 'tarama.pdf', Buffer.from(s, 'latin1'), /tarama/); await open(page, /tarama/)
  await view(page, 'Metin')
  await expect(page.locator('.pdf-page canvas')).toBeVisible()
  const b = (await page.locator('.pdf-page').boundingBox())!
  expect(Math.abs(b.height / b.width - 4 / 3)).toBeLessThan(.01)
})
