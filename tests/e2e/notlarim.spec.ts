import { expect, test, type Page } from '@playwright/test'
import { add, bars, epub, open, pdf, pos, select, turn } from './araclar'

const tool = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const shelf = async (p: Page) => { await bars(p); await p.getByRole('link', { name: /Kitaplarım/ }).first().click(); await expect(p.getByRole('heading', { name: 'Kitaplarım' })).toBeVisible() }

/** İki kitap: birinde notlu çizgi, diğerinde (PDF) çizgi. İlk kitapta kaldığın yer çizgiden ileridedir. */
async function setup(page: Page) {
  await page.goto('/')
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await open(page, /Issız Ağaç/)
  await turn(page); await page.waitForTimeout(900)
  const text = await select(page)
  await tool(page, 'Not ekle').first().click()
  await page.getByRole('textbox', { name: 'Notun' }).fill('Babama sor')
  await tool(page, 'Notu kaydet').click()
  await bars(page)
  await page.getByLabel('Kitaptaki yer').fill('700')
  await expect.poll(async () => (await pos(page))?.fraction).toBeGreaterThan(.5)
  await shelf(page)
  await add(page, 'b.pdf', await pdf(), /Deneme PDF/)
  await open(page, /Deneme PDF/)
  await page.locator('.pdf-page .textLayer span').first().waitFor()
  await page.evaluate(() => {
    const s = [...document.querySelectorAll('.pdf-page .textLayer span')].find(e => e.textContent!.trim().length > 15)!
    const r = document.createRange(); r.selectNodeContents(s); getSelection()!.removeAllRanges(); getSelection()!.addRange(r)
  })
  await tool(page, 'Mavi ile çiz').click()
  await shelf(page)
  return text
}

test('Notlarım bütün kitapların çizgi ve notlarını gösterir, arar, yerine götürür; kaldığın yer değişmez', async ({ page }) => {
  test.setTimeout(70_000)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  const text = await setup(page)
  const link = page.getByRole('link', { name: /Notlarım/ })
  await expect(link).toHaveText(/2/)
  await link.click()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([/Deneme PDF/, /Issız Ağaç/]) // son not alınan üstte
  await expect(page.getByText('2 not', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  const box = page.getByRole('searchbox', { name: 'Notlarda ara' })
  await box.fill('olmayan söz')
  await expect(page.getByText('notlarında geçmiyor', { exact: false })).toBeVisible()
  await box.fill('BABAMA')
  await expect(page.getByText('1 not', { exact: true })).toBeVisible()
  const before = await pos(page)
  await page.getByRole('button', { name: text }).click()
  await expect(page.locator('.bekle')).toHaveCount(0, { timeout: 15_000 })
  await expect(page.getByText('Kaldığın yer %', { exact: false })).toBeVisible()
  expect(page.url()).not.toMatch(/oku\/[^/]+\//) // yenilenince kaldığın yerden açılır
  await expect.poll(() => page.evaluate(() => (document.querySelector('[aria-label="Kitaptaki yer"]') as HTMLInputElement).valueAsNumber)).toBeLessThan(400)
  await page.waitForTimeout(1500)
  expect(await pos(page)).toEqual(before)
  await tool(page, 'Oraya dön').click()
  await expect.poll(() => page.evaluate(() => (document.querySelector('[aria-label="Kitaptaki yer"]') as HTMLInputElement).valueAsNumber)).toBeGreaterThan(600)

  await page.goBack()
  await expect(box).toHaveValue('BABAMA') // arama yerinde durur
  await page.getByRole('link', { name: 'Kitaplarıma dön' }).click()
  await link.click()
  await expect(box).toHaveValue('')
  expect(errors).toEqual([])
})

test('Notlarım’da not düzenlenir, silinir, geri alınır; okumayı sürdürünce yer kaydedilir', async ({ page }) => {
  test.setTimeout(70_000)
  const text = await setup(page)
  await page.getByRole('link', { name: /Notlarım/ }).click()
  const book = page.getByRole('region', { name: 'Issız Ağaç' })
  await book.getByRole('button', { name: 'Düzenle' }).click()
  await book.getByRole('textbox', { name: 'Not' }).fill('Anneme de sor')
  await page.getByRole('link', { name: 'Kitaplarıma dön' }).click() // kaydetmeden çıkılsa da not durur
  await page.getByRole('link', { name: /Notlarım/ }).click()
  await expect(book.getByText('Anneme de sor')).toBeVisible()
  await book.getByRole('button', { name: 'Sil', exact: true }).click()
  await expect(book).toHaveCount(0)
  await tool(page, 'Geri al').click()
  await expect(book.getByText('Anneme de sor')).toBeVisible()
  const file = page.waitForEvent('download')
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true }) })
  await tool(page, 'Issız Ağaç notlarını dışa aktar').click()
  expect((await file).suggestedFilename()).toBe('Issız Ağaç notları.md')

  const before = await pos(page)
  await book.getByRole('button', { name: text }).click()
  await expect(page.locator('.bekle')).toHaveCount(0, { timeout: 15_000 })
  await page.waitForTimeout(900)
  await turn(page)
  await expect.poll(async () => (await pos(page)).fraction).toBeLessThan(before.fraction - .2)
})

test('not yokken Notlarım ne yapılacağını söyler', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: /Notlarım/ })).toHaveCount(0)
  await add(page, 'a.epub', epub({ chapters: 1, paras: 2 }), /Issız Ağaç/)
  await page.getByRole('link', { name: /Notlarım/ }).click()
  await expect(page.getByText('Henüz not yok', { exact: false })).toBeVisible()
  await expect(page.getByRole('searchbox')).toHaveCount(0)
})
