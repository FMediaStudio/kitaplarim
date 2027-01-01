import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { encodeG4 } from '../../src/tarama/g4'
import { textLines } from '../../src/tarama/kucult'
import { cleanPage, toPbm } from '../../src/tarama/temizle'
import { PdfWriter } from '../../src/tarama/yazPdf'

it('G4: bütün uzunluklar ve gürültü, ayrı bir çözücüyle doğrulanmış çıktının aynısını verir', () => {
  const w = 6001, h = 5400, a = new Uint8Array(w * h)
  for (let y = 0; y < h; y += 2) { const l = y / 2; for (let x = 0; x < w; x++) a[y * w + x] = x < l ? 0 : x < 2 * l ? 1 : x < 2 * l + 9 ? 0 : 1 }
  let seed = 7
  const r = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, b = new Uint8Array(37 * 400)
  for (let i = 0; i < 50; i++) r()
  for (let i = 0, c = 0; i < b.length; i++) { if (r() < .5) c ^= 1; b[i] = c }
  const sha = (x: Uint8Array) => createHash('sha256').update(x).digest('hex').slice(0, 16)
  expect([sha(encodeG4(a, w, h)), sha(encodeG4(b, 37, 400))]).toEqual(['f3a676a6014b0d04', '120b709ecf6b0fb5'])
})
it('sararmış ve gölgeli kâğıt beyazlar, yazı kalır; renkli sayfa resim sayılır', () => {
  const w = 426, h = 600, p = new Uint8ClampedArray(w * h * 4)
  const ink = (x: number, y: number) => y % 20 < 3 && x > 40 && x < 380 && x % 9 < 5
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const k = 1 - y / h * .4; p.set(ink(x, y) ? [60 * k, 55 * k, 45 * k, 255] : [190 * k, 175 * k, 140 * k, 255], i) }
  const c = cleanPage(p, w, h)
  let wrong = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (c.px[y * w + x] !== +ink(x, y)) wrong++
  expect([c.picture, wrong]).toEqual([false, 0])
  for (let y = 100, i; y < 300; y++) for (let x = 50; x < 250; x++) { i = (y * w + x) * 4; p.set([200, 40, 40, 255], i) }
  expect(cleanPage(p, w, h).picture).toBe(true)
  expect([...toPbm(new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 1]), 9, 1).slice(-2)]).toEqual([128, 128])
})
it('gövde satırları aynı puntoda yazılır, başlık büyük kalır, güvensiz kelime atılır', () => {
  const l = (h: number, y: number, ...w: [string, number][]) => ({ baseline: { y0: y, y1: y }, rowAttributes: { rowHeight: h }, bbox: { y0: 0, y1: 0 }, words: w.map(([text, confidence], i) => ({ text, confidence, bbox: { x0: i * 50, x1: i * 50 + 40 } })) })
  const out = textLines([{ paragraphs: [{ lines: [l(90, 100, ['BAŞLIK', 95]), l(40, 200, ['bir', 95], ['iki', 95]), l(46, 260, ['üç', 95], ['~', 5]), l(41, 320, ['dört', 90])] }] }], .5, 400)
  expect(out.map(x => x.size)).toEqual([45, out[1].size, out[1].size, out[1].size])
  expect(out.map(x => x.words.map(w => w.text).join(' '))).toEqual(['BAŞLIK', 'bir iki', 'üç', 'dört'])
  expect(out[0].y).toBe(350)
  expect(textLines(null, 1, 1)).toEqual([])
})
it('PDF: sayfalar karışık eklense de sırada, adresler doğru', async () => {
  const w = new PdfWriter(), page = (t: string) => ({ width: 100, height: 200, kind: 'g4' as const, iw: 8, ih: 1, data: new Uint8Array([0]), lines: [{ y: 10, size: 10, words: [{ text: t, x0: 0, x1: 50 }] }] })
  w.add(1, page('iki')); w.add(0, page('bir'))
  const s = Buffer.from(await w.finish({ title: 'Ğü(ş)', author: '' }, [{ title: 'Bir', page: 0, items: [{ title: 'Alt', page: 1, items: [] }] }]).arrayBuffer()).toString('latin1')
  const start = +s.match(/startxref\n(\d+)/)![1], rows = s.slice(start).match(/^\d{10} 00000 n $/gm)!
  rows.forEach((r, i) => expect(s.slice(+r.slice(0, 10)).startsWith(`${i + 1} 0 obj`)).toBe(true))
  expect(s.match(/Kids\[(\d+) 0 R (\d+)/)!.slice(1).map(Number)).toEqual([9, 6])
  expect(s).toContain('<FEFF011e00fc0028015f0029>')
})
