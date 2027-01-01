import { expect, test, type Page } from '@playwright/test'
import { bars, open } from './araclar'

const phone = (p: Page) => p.viewportSize()!.width < 1000
const tool = (p: Page, name: string) => p.getByRole('button', { name, exact: true })

/** Sararmış kâğıda basılmış, yazısı olmayan "taranmış" kitap: iki yazı sayfası ve renkli kapak. */
async function scan(page: Page, size = 11 * 1024 * 1024): Promise<Buffer> {
  const jpegs = await page.evaluate(() => [0, 1, 2].map(n => {
    const c = document.createElement('canvas'), g = c.getContext('2d')!
    c.width = 1000; c.height = 1500
    g.fillStyle = '#b9ab8c'; g.fillRect(0, 0, 1000, 1500)
    if (!n) for (let i = 0; i < 300; i++) { g.fillStyle = `hsl(${i * 37} 80% 50%)`; g.fillRect(i % 20 * 50, Math.floor(i / 20) * 100, 50, 100) }
    else {
      g.fillStyle = '#2c2620'; g.font = '34px Georgia, serif'
      const t = [`Sayfa ${n} burada başlıyor ve uzun sürüyor.`, 'Işığın değdiği yaşlı ağaç ıssız bir', 'öğleden sonra gölgesini bahçeye verdi.', 'Köpek uyuyor, çocuklar koşuyordu.']
      for (let i = 0; i < 20; i++) g.fillText(t[i % 4], 90, 160 + i * 60)
    }
    return c.toDataURL('image/jpeg', .9).split(',')[1]
  }))
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')], at: number[] = [], put = (n: number, head: string, body?: Buffer) => {
    at[n] = parts.reduce((s, b) => s + b.length, 0)
    parts.push(Buffer.from(`${n} 0 obj\n${head}\n`), ...body ? [Buffer.from('stream\n'), body, Buffer.from('\nendstream\n')] : [], Buffer.from('endobj\n'))
  }
  put(1, '<</Type/Catalog/Pages 2 0 R>>')
  put(2, '<</Type/Pages/Count 3/Kids[3 0 R 6 0 R 9 0 R]>>')
  jpegs.forEach((j, i) => {
    const n = 3 + i * 3, img = Buffer.from(j, 'base64'), ops = Buffer.from('q 400 0 0 600 0 0 cm /I Do Q')
    put(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 600]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>>>`)
    put(n + 1, `<</Length ${ops.length}>>`, ops)
    put(n + 2, `<</Type/XObject/Subtype/Image/Width 1000/Height 1500/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${img.length}>>`, img)
  })
  const fill = Buffer.alloc(size, 'x')
  put(12, `<</Length ${fill.length}>>`, fill)
  const start = parts.reduce((s, b) => s + b.length, 0)
  parts.push(Buffer.from(`xref\n0 13\n0000000000 65535 f \n${Array.from({ length: 12 }, (_, i) => `${String(at[i + 1]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size 13/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`))
  return Buffer.concat(parts)
}
const give = (p: Page, buffer: Buffer) => p.getByTestId('dosya').setInputFiles({ name: 'Eski Kitap.pdf', mimeType: 'application/pdf', buffer })
const sizes = (p: Page) => p.evaluate(() => new Promise<number[]>(ok => { const r = indexedDB.open('kitaplarim'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.filter(b => !b.deleted).map(b => b.size)) } } }))

test('taranmış kitap bilgisayarda sorularak küçülür ve yazısı aranır; telefonda sorulmaz', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await give(page, await scan(page))
  const dialog = page.getByRole('dialog')
  if (phone(page)) {
    await expect(page.getByRole('link', { name: /Eski Kitap/ })).toBeVisible({ timeout: 15_000 })
    await expect(dialog).toHaveCount(0)
    await tool(page, 'Eski Kitap seçenekleri').click()
    await expect(tool(page, 'Kitabı sil')).toBeVisible()
    await expect(tool(page, 'Küçült ve yazıya çevir')).toHaveCount(0)
    return
  }
  await expect(dialog).toContainText('Bu PDF taranmış: 3 sayfanın', { timeout: 20_000 })
  await expect(dialog.getByRole('img')).toHaveCount(2)
  await expect(page.getByRole('link', { name: /Eski Kitap/ })).toHaveCount(0)
  await tool(page, 'Küçült').click()
  await expect(page.getByText('“Eski Kitap” hazır', { exact: false })).toBeVisible({ timeout: 60_000 })
  expect((await sizes(page))[0]).toBeLessThan(1e6)

  await open(page, /Eski Kitap/)
  // Kapak renkli kalır, yazı sayfasının zemini beyaz olur.
  const color = (n: number) => page.evaluate(n => { const c = document.querySelector<HTMLCanvasElement>(`.pdf-page[data-n="${n}"] canvas`); if (!c) return null; const d = c.getContext('2d')!.getImageData(Math.round(c.width * .03), Math.round(c.height * .5), 1, 1).data; return [d[0], d[1], d[2]] }, n)
  await expect.poll(async () => { const c = await color(1); return c && Math.max(...c) - Math.min(...c) }).toBeGreaterThan(60)
  await page.getByLabel('Kitaptaki yer').fill('500')
  await expect.poll(() => color(2)).toEqual([255, 255, 255])
  await expect.poll(() => page.locator('.pdf-page[data-n="2"] .textLayer').innerText()).toContain('yaşlı ağaç ıssız')
  await bars(page); await tool(page, 'Ara').click()
  await page.getByRole('searchbox').or(page.getByPlaceholder(/ara/i)).first().fill('çocuklar koşuyordu')
  await page.keyboard.press('Enter')
  await expect(page.locator('.sonuclar button').first()).toContainText('çocuklar koşuyordu')
})

test('soru geçilebilir; raftaki kitap sonradan küçültülür, yer ve yer imi taşınır, eskisi durur', async ({ page }) => {
  test.skip(phone(page), 'yalnızca bilgisayarda')
  test.setTimeout(90_000)
  await page.goto('/')
  await give(page, await scan(page))
  await tool(page, 'Olduğu gibi ekle').click({ timeout: 20_000 })
  await open(page, /Eski Kitap/)
  await page.getByLabel('Kitaptaki yer').fill('500')
  await page.waitForTimeout(900)
  await tool(page, 'Yer imi ekle').click()
  await page.goto('/#/')
  await tool(page, 'Eski Kitap seçenekleri').click()
  await tool(page, 'Küçült ve yazıya çevir').click()
  const ocr = page.getByRole('checkbox')
  await expect(ocr).toBeChecked({ timeout: 20_000 })
  await ocr.uncheck()
  await tool(page, 'Küçült').click()
  await expect(page.getByText('“Eski Kitap (küçük)” hazır', { exact: false })).toBeVisible({ timeout: 40_000 })
  expect((await sizes(page)).length).toBe(2)
  const copied = await page.evaluate(() => new Promise<any>(ok => { const r = indexedDB.open('kitaplarim'); r.onsuccess = () => { const t = r.result.transaction(['positions', 'marks']), a = t.objectStore('positions').getAll(), b = t.objectStore('marks').getAll(); t.oncomplete = () => { r.result.close(); ok([a.result.map(x => x.loc), b.result.map(x => x.loc)]) } } }))
  for (const two of copied) { expect(two.length).toBe(2); expect(two[0]).toBe(two[1]) }
})

test('vazgeçmek ve durdurmak rafta iz bırakmaz; yazılı PDF için sorulmaz', async ({ page }) => {
  test.skip(phone(page), 'yalnızca bilgisayarda')
  test.setTimeout(90_000)
  await page.goto('/')
  const file = await scan(page)
  await give(page, file)
  await tool(page, 'Kapat').click({ timeout: 20_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Dil verisi hiç gelmez: durdurma yine çalışmalı. (context: servis çalışanının isteklerini de tutar)
  await page.context().route('**/yazi/**', () => {})
  await give(page, file)
  await tool(page, 'Küçült').click({ timeout: 20_000 })
  await tool(page, 'Durdur').click()
  await expect(page.getByText('Küçültme durduruldu', { exact: false })).toBeVisible()
  await expect(page.locator('.kucultme')).toHaveCount(0)
  expect(await sizes(page)).toEqual([])
  // Dil verisi inemezse söylenir ve rafa yarım kitap konmaz.
  await page.context().unroute('**/yazi/**')
  await page.context().route('**/yazi/**', r => r.abort())
  await give(page, file)
  await tool(page, 'Küçült').click({ timeout: 20_000 })
  await expect(page.getByText('küçültülemedi', { exact: false })).toBeVisible({ timeout: 20_000 })
  expect(await sizes(page)).toEqual([])
  const { bigPdf } = await import('./araclar')
  await page.getByTestId('dosya').setInputFiles({ name: 'yazili.pdf', mimeType: 'application/pdf', buffer: await bigPdf(11 * 1024 * 1024) })
  await expect(page.getByRole('link', { name: /Deneme PDF/ })).toBeVisible({ timeout: 15_000 })
})
