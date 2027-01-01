import { expect, test } from 'vitest'
import { gurultu, harfler, kareler, konumlar, sapka, siralar, sozcukler } from '../../src/ses/dil'

const ortak = ' !"%&\'(),-./:;?abcdefghijklmnopqrstuvwxyz'
const ema = new Set(ortak + 'çöüğış'), okur = new Set(ortak + 'çğıöşüâîû')

test('sıra sayıları ve Romen rakamları okunur', () => {
  expect(siralar('3. kat ve 1. Dünya Savaşı')).toBe('üçüncü kat ve birinci Dünya Savaşı')
  expect(siralar('XIX. yüzyılda II. Mahmut, IV. Murat')).toBe('on dokuzuncu yüzyılda ikinci Mahmut, dördüncü Murat')
  expect(siralar('2. 3. ve 120. sırada')).toBe('ikinci üçüncü ve yüz yirminci sırada')
  expect(siralar('bkz. s. 12')).toBe('bakınız sayfa 12')
  for (const s of ['Toplam 3.', '29.10.1923 tarihinde', '1.250.000 lira', 'Ali. Veli', '0. gün', 'C. Ronaldo']) expect(siralar(s)).toBe(s)
})
test('düşen şapkalar yerine konur, başka kelimelere dokunulmaz', () => {
  expect(sapka('kar hala yağıyor, rüzgar soğuk')).toBe('kar hâlâ yağıyor, rüzgâr soğuk')
  expect(sapka('hala kızı geldi')).toBe('hala kızı geldi')
  expect(sapka('şirketin karı arttı')).toBe('şirketin kârı arttı')
  expect(sapka('mekanik kaset, kafile')).toBe('mekanik kaset, kafile')
  expect(sapka('halasının hikayesi')).toBe('halasının hikâyesi')
})
test('harfler modelin abecesine çevrilir', () => {
  expect(harfler('“IŞIK, İzmir’de…”', ema)).toBe('"ışık, izmir\'de..."')
  expect(harfler('hâlâ café 本', ema)).toBe('hala cafe.')
  expect(harfler('hâlâ', okur)).toBe('hâlâ.')
  expect(harfler('bitti,', ema)).toBe('bitti.')
  expect(harfler('“—”', ema)).toBe('')
})
test('kareler ve konumlar sözcük sırasını korur', () => {
  const { cw, ilk, n } = sozcukler('ab cde.')
  expect([cw, ilk, n]).toEqual([[0, 0, 0, 1, 1, 1, 1], [0, 0, 0, 3, 3, 3, 3], 2])
  const sure = Float32Array.from([2, 2, 1, 1, 1, 1, 1]), { T, fw, fp } = kareler(cw, n, sure)
  expect([T, [...fw]]).toEqual([9, [0, 0, 0, 0, 0, 1, 1, 1, 1]])
  const { cg, fg } = konumlar(cw, ilk, n, sure, fw, fp)
  for (const a of [cg, fg]) for (let i = 1; i < a.length; i++) expect(a[i]).toBeGreaterThan(a[i - 1])
  expect(gurultu(5)).toEqual(gurultu(5))
})
