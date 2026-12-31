import { expect, test, type Page } from '@playwright/test'
import { add, bars, bookFrame, epub, mobi, open, pdf, pos, select } from './araclar'

const phone = (p: Page) => p.viewportSize()!.width < 1000
const tool = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const toast = (p: Page) => p.locator('.toast')
test.beforeEach(({ page }) => page.goto('/'))

test('Geri tuşu önce paneli kapatır, sonra kitaptan çıkar', async ({ page }) => {
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await page.getByRole('button', { name: /seçenekleri/ }).click()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /Issız Ağaç/ })).toBeVisible()
  await open(page, /Issız Ağaç/)
  await tool(page, 'Yazı').click()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('metin')).toBeVisible()
  // Yazarken Geri: panel kapanır, yazılan kalır.
  await select(page)
  await page.getByRole('button', { name: /^Not ekle$/ }).first().click()
  await page.getByRole('textbox', { name: 'Notun' }).fill('geri tuşu')
  await page.goBack()
  await expect(toast(page)).toContainText('Not kaydedildi')
  await expect(page.getByTestId('metin')).toBeVisible()
  // Panel açıkken "Kitaplarım" da doğru çalışır; ardından Geri kitabı yeniden açmaz.
  await bars(page)
  await tool(page, 'Yazı').click()
  if (phone(page)) await tool(page, 'Kapat').click()
  await page.getByRole('link', { name: /Kitaplarım/ }).click()
  await expect(page.getByRole('link', { name: /Issız Ağaç/ })).toBeVisible()
  await page.waitForTimeout(300)
  expect(new URL(page.url()).hash.replace('#/', '').replace('#', '')).toBe('')
  await open(page, /Issız Ağaç/)
  await page.goBack()
  await expect(page.getByRole('link', { name: /Issız Ağaç/ })).toBeVisible()
})

test('atlayınca önceki yere dönülür', async ({ page }) => {
  await add(page, 'a.epub', epub({ extra: '<p><a id="ic" href="b5.xhtml">sona git</a></p>' }), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  const at = () => page.getByLabel('Kitaptaki yer').getAttribute('aria-valuetext')
  const ilk = await at()
  expect(ilk).toMatch(/^%\d+$/)
  await bookFrame(page).evaluate(() => (document.querySelector('#ic') as HTMLElement).click())
  await expect(toast(page)).toContainText(/noktasındasın/)
  expect(await at()).not.toBe(ilk)
  await tool(page, 'Geri dön').click()
  await expect.poll(at).toBe(ilk)
  await page.getByLabel('Kitaptaki yer').fill('700')
  await expect(toast(page)).toContainText(/%[67]\d noktasındasın/)
  await tool(page, 'Geri dön').click()
  await expect.poll(at).toBe(ilk)
  await expect.poll(async () => Math.round((await pos(page)).fraction * 100)).toBe(+ilk!.slice(1))
})

test('arama ve not alanı hazır açılır, arama sonuçları kaybolmaz', async ({ page }) => {
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  const ilk = await page.getByLabel('Kitaptaki yer').getAttribute('aria-valuetext')
  await tool(page, 'Ara').click()
  await page.waitForTimeout(100)
  await page.keyboard.type('köpek')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/^\d+\+? sonuç$/)).toBeVisible()
  const n = await page.locator('.sonuclar li').count()
  await page.locator('.sonuclar button').nth(5).click()
  if (phone(page)) {
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await bars(page)
    await tool(page, 'Ara').click()
    await expect(page.getByLabel('Aranacak metin')).toHaveValue('köpek')
    await expect(page.locator('.sonuclar li')).toHaveCount(n)
  }
  // Birkaç sonuç gezilse de ilk okunan yere dönülür.
  await page.locator('.sonuclar button').nth(n - 1).click()
  await page.waitForTimeout(1000)
  if (phone(page)) await expect(toast(page)).toContainText('Geri dön')
  await tool(page, 'Geri dön').click()
  await expect(page.getByLabel('Kitaptaki yer')).toHaveAttribute('aria-valuetext', ilk!)
  if (phone(page)) { await bars(page); await tool(page, 'Ara').click() }
  await tool(page, 'Kapat').click()
  await select(page)
  await page.getByRole('button', { name: /^Not ekle$/ }).first().click()
  await page.waitForTimeout(100)
  await page.keyboard.type('hemen yazdım')
  await expect(page.getByRole('textbox', { name: 'Notun' })).toHaveValue('hemen yazdım')
  await page.keyboard.press('Escape')
  await select(page)
  await page.getByRole('button', { name: 'Mavi ile çiz' }).focus()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('klavye: Escape paneli kapatır, çubuklar geri gelir, kaydırma tuşları çalışır', async ({ page }) => {
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await add(page, 'b.pdf', await pdf(), /b|PDF/i)
  await open(page, /Issız Ağaç/)
  await tool(page, 'Yazı').click()
  await bookFrame(page).evaluate(() => { document.body.tabIndex = -1; document.body.focus(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  if (phone(page)) {
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.okuma.acik')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.locator('.okuma.acik')).toHaveCount(1)
  }
  await page.goto('/#/')
  await page.locator('main li a').filter({ hasNotText: 'Issız' }).click()
  await expect(page.locator('.bekle')).toHaveCount(0)
  await page.waitForTimeout(500)
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown')
  await expect.poll(() => page.locator('.pdf').evaluate(e => e.scrollTop)).toBeGreaterThan(60)
  await page.keyboard.press('End')
  await expect(page.getByLabel('Kitaptaki yer')).toHaveAttribute('aria-valuetext', '12 / 12')
})

test('dokunma: çubuklar açıkken satır atlanmaz, kenar boşluğu çalışır, bildirim engel olmaz', async ({ page }) => {
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await expect(toast(page)).toBeVisible()
  // Bildirim hâlâ ekrandayken altındaki kitap açılabilir.
  const b = (await toast(page).locator('span').boundingBox())!
  const alt = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.toast'), [b.x + 5, b.y + b.height / 2])
  expect(alt).toBe(false)
  await open(page, /Issız Ağaç/)
  const box = (await page.getByTestId('metin').boundingBox())!, loc = async () => (await pos(page))?.loc
  if (phone(page)) {
    await page.mouse.click(box.x + box.width - 30, box.y + 300)
    await expect(page.locator('.okuma.acik')).toHaveCount(0)
    await page.waitForTimeout(900)
    expect(await loc()).toBeUndefined()
  }
  await page.mouse.click(box.x + box.width - 3, box.y + 300)
  await expect.poll(loc).toBeTruthy()
})

test('kapaksız kitap kapak görünümünde bir kez aranır', async ({ page }) => {
  await add(page, 'm.mobi', mobi('Kapaksız'), /Kapaksız/)
  await tool(page, 'Kapak görünümü').click()
  await expect(page.locator('span.kapak span')).toHaveText('Kapaksız')
  expect(await page.evaluate(() => new Promise(ok => { const r = indexedDB.open('kitaplarim'); r.onsuccess = () => { const q = r.result.transaction('covers').objectStore('covers').getAll(); q.onsuccess = () => ok(q.result.map((b: Blob) => b.size)) } }))).toEqual([0])
})

test('pencere kapanır kapanmaz başka sayfaya geçilirse geri dönülmez', async ({ page }) => {
  await page.goto('/'); await add(page, 'a.epub', epub(), /Issız Ağaç/)
  for (const bekle of [0, 1, 3, 8]) {
    await page.goto('/#/'); await open(page, /Issız Ağaç/); await select(page)
    await page.getByRole('button', { name: 'Mavi ile çiz' }).evaluate(async (b: HTMLElement, ms) => {
      b.click()
      await new Promise(r => setTimeout(r, ms))
      location.hash = '#/esitleme'
    }, bekle)
    await page.waitForTimeout(700)
    expect(await page.evaluate(() => location.hash)).toBe('#/esitleme')
    await expect(page.getByRole('heading', { name: /Eşitleme/ }).first()).toBeVisible()
  }
})

test('arama bitmeden açılan sonuç, aramaya dönünce yine görünür', async ({ page }) => {
  await add(page, 'a.epub', epub({ chapters: 280, paras: 2 }), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  if (phone(page)) await bars(page).catch(() => {})
  await tool(page, 'Ara').click()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  await page.getByLabel('Aranacak metin').fill('Bölüm')
  await page.keyboard.press('Enter')
  const row = page.locator('.sonuclar button').nth(25)
  // Arama sürerken, sayfa içinden tıklanır: dışarıdan tıklama aramanın bitmesine yetişmeyebilir.
  expect(await page.evaluate(() => new Promise<string>(ok => {
    const f = () => {
      const b = document.querySelectorAll<HTMLElement>('.sonuclar button')[25]
      if (!b) return requestAnimationFrame(f)
      const s = document.querySelector('.araform ~ [role=status]')!.textContent!
      b.click(); ok(s)
    }
    f()
  }))).toContain('Aranıyor')
  if (!phone(page)) await page.keyboard.press('Escape')
  await expect(page.locator('.sonuclar')).toHaveCount(0)
  if (phone(page)) { if (!await tool(page, 'Ara').isVisible()) await bars(page) }
  await tool(page, 'Ara').click()
  await expect(row).toHaveAttribute('aria-current', 'true', { timeout: 20_000 })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await expect(page.locator('.sonuclar ~ *, .araform ~ [role=status]').first()).not.toContainText('Aranıyor', { timeout: 20_000 })
  await expect(row).toBeInViewport()
})

test.describe('parmakla', () => {
  test.use({ viewport: { width: 394, height: 702 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3.25 })
  test('kenarda dokunmaya yanıt vermeyen şerit yoktur', async ({ page }) => {
    await add(page, 'a.epub', epub(), /Issız Ağaç/)
    await open(page, /Issız Ağaç/)
    await page.touchscreen.tap(197, 350)
    await expect(page.locator('.okuma.acik')).toHaveCount(0)
    const at = async () => +await page.getByLabel('Kitaptaki yer').inputValue()
    const sag = [380, 383, 385, 386, 387, 388, 390, 392], sol = [1, 3, 5, 6, 7, 8, 9, 14]
    const adim: number[] = []
    for (const x of [...sag, ...sol]) {
      const a = await at()
      await page.touchscreen.tap(x, 350)
      await page.waitForTimeout(500)
      adim.push(Math.round((await at() - a) / 20))
    }
    // Her dokunuş tam bir sayfa çevirir: ne eksik ne iki kez.
    expect(adim).toEqual([...sag.map(() => 1), ...sol.map(() => -1)])
  })
})
