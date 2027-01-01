import { expect, it } from 'vitest'
import { blocksOf, type PdfItem } from '../../src/engine/pdfText'

/** [yazı, x, y, yükseklik, genişlik] */
const satir = (v: [string, number, number, number?, number?][]): PdfItem[] => v.map(([str, x, y, h = 10, w = str.length * 5]) => ({ str, hasEOL: true, transform: [h, 0, 0, h, x, y], width: w, height: h }))
const metin = (items: PdfItem[]) => blocksOf(items).map(b => `${b.kind[0]}:` + b.parts.map(p => p.text + (p.join === 'bosluk' ? '_' : p.join === 'tire' ? '~' : '')).join(''))

it('satırlar paragrafa birleşir, tireyle bölünen kelime bağlanır, harf sırası değişmez', () => {
  const v = satir([['Uzun bir satırın sonunda keli-', 50, 700, 10, 300], ['me bölünür ve devam eder', 50, 688, 10, 300], ['sonra biter.', 50, 676], ['Yeni paragraf burada.', 50, 655, 10, 300]])
  expect(metin(v)).toEqual(['m:Uzun bir satırın sonunda keli-~me bölünür ve devam eder_sonra biter.', 'm:Yeni paragraf burada.'])
  expect(blocksOf(v).flatMap(b => b.parts).map(p => p.text).join('')).toBe(v.map(i => i.str).join(''))
})
it('girintiyle, kısa biten satırla ve konuşma çizgisiyle paragraf başlar', () => {
  expect(metin(satir([['Birinci paragrafın dolu satırı', 50, 700, 10, 300], ['burada uzunca biter.', 50, 688, 10, 295], ['Girintili yeni paragraf', 65, 676, 10, 285], ['devamı da burada. Kısa.', 50, 664, 10, 120], ['Dolu satır yeniden başlar', 50, 652, 10, 300], ['ve sürer gider.', 50, 640, 10, 298], ['— Nereye?', 50, 628, 10, 60]])).length).toBe(4)
})
it('başlık ayrılır, sayfa numarası gizlenir', () => {
  const g = (a: number, b: number) => Array.from({ length: a }, (_, i) => [`Gövde satırı burada ${i} devam eder`, 50, b - i * 12, 10, 300] as [string, number, number, number, number])
  expect(metin(satir([['BİRİNCİ BÖLÜM', 50, 740, 18], ...g(8, 700), ['– 42 –', 200, 30]])).map(x => x[0])).toEqual(['b', 'm', 'g'])
})
it('sütun değişince cümle bölünmez; boş ve biçimsiz girdi hata vermez', () => {
  expect(metin(satir([['Sol sütun satırı', 50, 700, 10, 140], ['cümlenin ortasında', 50, 688, 10, 140], ['sağ sütunda sürer', 250, 700, 10, 140], ['ve biter.', 250, 688, 10, 60]])).length).toBe(1)
  expect(blocksOf([])).toEqual([])
  expect(blocksOf([{}, { str: '', hasEOL: true }, { str: ' ' }]).flatMap(b => b.parts).map(p => p.text).join('')).toBe(' ')
})
