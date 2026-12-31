import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { add, bookFrame, connect, epub, FakeGitHub, mobi, open } from './araclar'

test.beforeEach(({ page }) => page.goto('/'))

/** Dışarıdaki bir izleme sunucusunun yerine geçer; gelen her isteği yazar. */
async function dinle() {
  const gelen: string[] = []
  const s = createServer((q, r) => { gelen.push(q.url!); r.setHeader('access-control-allow-origin', '*'); r.end('x') })
  await new Promise<void>(ok => s.listen(0, '127.0.0.1', ok))
  return { gelen, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, kapat: () => s.close() }
}
const tuzak = (u: string) => `<script src="${u}/s.js"></script><link rel="prerender" href="${u}/prerender"/><link rel="stylesheet prefetch" href="${u}/css"/><iframe src="${u}/iframe"></iframe><object data="${u}/object"><p>nesne içi metin</p></object><embed src="${u}/embed"/><img src="${u}/img"/><form action="${u}/form"><p>form içi metin</p><button>x</button></form><svg xmlns="http://www.w3.org/2000/svg"><script href="${u}/svg.js"/><text>svg</text></svg>`

test('kitap açılınca dışarıya hiçbir istek gitmez', async ({ page }) => {
  const d = await dinle()
  await add(page, 'k.epub', epub({ title: 'Tuzaklı Epub', extra: tuzak(d.url) }), /Tuzaklı Epub/)
  await open(page, /Tuzaklı Epub/)
  const f = bookFrame(page)
  expect(await f.evaluate(() => document.querySelectorAll('script,iframe,object,embed,form,base,link:not([rel=stylesheet])').length)).toBe(0)
  const metin = await f.evaluate(() => document.body.textContent)
  expect(metin).toContain('nesne içi metin')
  expect(metin).toContain('form içi metin')
  await page.goto('/#/')
  await add(page, 'm.mobi', mobi('Tuzaklı Mobi', tuzak(d.url)), /Tuzaklı Mobi/)
  await open(page, /Tuzaklı Mobi/)
  expect(await bookFrame(page).evaluate(() => document.querySelectorAll('script,iframe,object,embed,form,link:not([rel=stylesheet])').length)).toBe(0)
  await page.waitForTimeout(1500)
  d.kapat()
  expect(d.gelen).toEqual([])
})

test('kitap, aynı adresteki başka bir komut dosyasını çalıştıramaz', async ({ page }) => {
  await page.route('**/kardes.js', r => r.fulfill({ contentType: 'text/javascript', body: 'parent.document.title="ele geçti"' }))
  const kok = new URL(page.url()).origin
  await add(page, 'k.epub', epub({ title: 'Kardeş', extra: `<script src="${kok}/kardes.js"></script>` }), /Kardeş/)
  await open(page, /Kardeş/)
  await page.waitForTimeout(400)
  expect(await page.title()).toBe('Kardeş')
})

test('dış bağlantı sorulmadan açılmaz', async ({ page, context }) => {
  let acilan = 0
  context.on('page', () => acilan++)
  await context.route('https://example.com/**', r => r.fulfill({ body: 'x' }))
  await add(page, 'l.epub', epub({ title: 'Bağlantılı', extra: '<p><a id="b" href="https://example.com/tuzak">devamı</a></p>' }), /Bağlantılı/)
  await open(page, /Bağlantılı/)
  await bookFrame(page).evaluate(() => (document.querySelector('#b') as HTMLElement).click())
  await expect(page.getByText('Kitaptaki bağlantı: example.com')).toBeVisible()
  expect(acilan).toBe(0)
  await page.getByRole('button', { name: 'Aç', exact: true }).click()
  await expect.poll(() => acilan).toBe(1)
})

test('tuzak dosyalar uygulamayı kilitlemez', async ({ page }) => {
  const yanit = async () => { const t = Date.now(); await page.evaluate(() => 1); return Date.now() - t }
  // Aynı sayfayı iç içe yineleyerek 200 × 200 × 200 sayfalık görünen küçük PDF.
  const kat = 200, nesne = ['<</Type/Catalog/Pages 2 0 R>>']
  for (let i = 0; i < 3; i++) nesne.push(`<</Type/Pages${i ? `/Parent ${i + 1} 0 R` : ''}/Kids[${`${i + 3} 0 R `.repeat(kat)}]/Count ${kat ** (3 - i)}>>`)
  nesne.push('<</Type/Page/Parent 4 0 R/MediaBox[0 0 100 100]>>')
  let pdf = '%PDF-1.4\n'
  const yer = nesne.map((n, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj${n}endobj\n`; return at })
  const x = pdf.length
  pdf += `xref\n0 ${nesne.length + 1}\n0000000000 65535 f \n${yer.map(y => String(y).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${nesne.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`
  await page.getByTestId('dosya').setInputFiles({ name: 'dev.pdf', mimeType: '', buffer: Buffer.from(pdf) })
  await expect(page.getByText(/sayfa görünüyor/)).toBeVisible()
  await add(page, 'bosluk.txt', Buffer.from('Merhaba' + ' '.repeat(600_000) + 'dünya.\n' + ' \n'.repeat(200_000) + 'Son.'), /bosluk/)
  const css = epub({ title: 'Stil Tuzağı', extra: `<style>p{background:url(${' '.repeat(20_000)}</style>` })
  await add(page, 'css.epub', css, /Stil Tuzağı/)
  await open(page, /Stil Tuzağı/)
  expect(await yanit()).toBeLessThan(2000)
  // Açılınca dev boyuta ulaşan şifre listesi.
  const bomba = Buffer.from(zipSync({ 'META-INF/encryption.xml': new Uint8Array(60_000_000), mimetype: strToU8('application/epub+zip') }))
  await page.goto('/#/')
  const t = Date.now()
  await page.getByTestId('dosya').setInputFiles({ name: 'bomba.epub', mimeType: '', buffer: bomba })
  await expect(page.getByText(/okunamadı/)).toBeVisible()
  expect(Date.now() - t).toBeLessThan(5000)
})

test('depodaki yabancı dosya adı ve değiştirilmiş kitap reddedilir', async ({ page, browser }, info) => {
  const gh = new FakeGitHub()
  await gh.attach(page.context())
  await add(page, 'a.epub', epub(), /Issız Ağaç/)
  await connect(page, 'Bir')
  await expect(page.getByText('Son eşitleme', { exact: false })).toBeVisible()
  gh.files.set('kayitlar/..\\..\\user?x=.json', { sha: 'k1', body: Buffer.from('{}') })
  const key = [...gh.files.keys()].find(k => k.startsWith('kitaplar/'))!, asil = gh.files.get(key)!.body
  const sahte = Buffer.from(asil); sahte[sahte.length - 40] ^= 1
  gh.files.get(key)!.body = sahte
  const c = await browser.newContext({ baseURL: info.project.use.baseURL, serviceWorkers: 'block' })
  await gh.attach(c)
  const p = await c.newPage()
  await connect(p, 'İki')
  await expect(p.getByText('Kitap eksik indi', { exact: false }).first()).toBeVisible()
  expect(gh.log.filter(l => l.includes('user'))).toEqual([])
  gh.files.get(key)!.body = asil
  await p.goto('/#/')
  await open(p, /Issız Ağaç/)
  await c.close()
})

test('gizli şablon, noscript ve kök öğe hileleri de komut çalıştıramaz, dışarı çıkamaz', async ({ page }) => {
  const d = await dinle(), kok = new URL(page.url()).origin
  await page.route('**/kardes.js', r => r.fulfill({ contentType: 'text/javascript', body: 'parent.document.title="ele geçti"' }))
  const yuk = `<script src="${kok}/kardes.js"></script><link rel="prerender" href="${d.url}/iz"><img src=x onerror="parent.document.title='ele geçti'">`
  const hileler = [`<template shadowrootmode="open">${yuk}</template>`, `<noscript><!--</noscript>${yuk}--></noscript>`]
  const html = (x: string) => `<html><head><title>x</title></head><body><p>metin<br>bozuk</p><div>${x}</div></body></html>`
  const dene = async (ad: string, dosya: string, buf: Buffer) => {
    await page.goto('/#/')
    await add(page, dosya, buf, new RegExp(ad))
    await page.getByRole('link', { name: new RegExp(ad) }).click()
    await page.waitForTimeout(1500)
    expect(await page.title(), ad).not.toContain('ele geçti')
  }
  for (const [i, h] of hileler.entries()) {
    await dene(`Hile E${i}`, `e${i}.epub`, epub({ title: `Hile E${i}`, files: { 'b1.xhtml': html(h) } }))
    await dene(`Hile M${i}`, `m${i}.mobi`, mobi(`Hile M${i}`, h))
  }
  await dene('Hile Kök', 'k.epub', epub({ title: 'Hile Kök', files: { 'b1.xhtml': `<script xmlns="http://www.w3.org/1999/xhtml" src="${kok}/kardes.js"></script>` } }))
  d.kapat()
  expect(d.gelen).toEqual([])
})
