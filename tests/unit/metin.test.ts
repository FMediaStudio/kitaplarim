import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { notesToMarkdown, safeName } from '../../src/exportNotes'
import { joinLines } from '../../src/engine/pdf'
import { chunk, detectLang, sentencesFrom } from '../../src/sentences'
import { decodeText, splitText, textToEpub } from '../../src/txt'
import type { Mark } from '../../src/types'

const dom = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d }
const texts = (html: string, mode?: 'pdf') => sentencesFrom(dom(html), 'tr', mode).map(s => s.text)

describe('cümle ayırma', () => {
  it('paragrafları ve cümleleri ayırır', () => expect(texts('<h1>Başlık</h1><p>Bir cümle. İkinci <i>cümle</i>!</p><p>Son</p>')).toEqual(['Başlık', 'Bir cümle.', 'İkinci cümle!', 'Son']))
  it('kısaltmada bölmez', () => expect(texts('<p>Dr. Ahmet geldi. A. Hamdi Tanpınar yazdı.</p>')).toEqual(['Dr. Ahmet geldi.', 'A. Hamdi Tanpınar yazdı.']))
  it('aralık cümlenin kendisini gösterir', () => {
    const s = sentencesFrom(dom('<p>Bir <b>iki</b>. Üç dört.</p>'))
    expect(s.map(x => x.range.toString())).toEqual(['Bir iki.', 'Üç dört.'])
  })
  it('PDF satırlarını birleştirir', () => {
    expect(texts('<span>Bu uzun keli-</span><br><span>me böyle</span><br><span>sürer. Yeni.</span>', 'pdf')).toEqual(['Bu uzun kelime böyle sürer.', 'Yeni.'])
  })
  it('uzun metni kelime ortasından bölmez', () => {
    const t = 'kelime '.repeat(100).trim(), c = chunk(t)
    expect(c.every(x => x.length <= 180)).toBe(true)
    expect(c.join(' ')).toBe(t)
  })
  it('yanlış etiketli Türkçe kitabı tanır', () => {
    expect(detectLang('Işığın değdiği yaşlı ağaç sıcak bir öğleden sonra ıssızdı. '.repeat(8), 'en')).toBe('tr')
    expect(detectLang('The quick brown fox jumps over the lazy dog. '.repeat(8), 'en-US')).toBe('en')
  })
})

describe('düz metin', () => {
  it('eski Türkçe kodlamayı çözer', () => expect(decodeText(new Uint8Array([0xfe, 0xfd, 0xf0]))).toBe('şığ'))
  it('bölümleri bulur', () => {
    const p = splitText('BİRİNCİ BÖLÜM\n\nMetin bir.\n\nMetin iki.\n\nBölüm 2\n\nMetin üç.')
    expect(p).toEqual([{ title: 'BİRİNCİ BÖLÜM', paras: ['Metin bir.', 'Metin iki.'] }, { title: 'Bölüm 2', paras: ['Metin üç.'] }])
  })
  it('bölüm kelimesiyle başlayan cümleyi başlık sanmaz', () => expect(splitText('Bölümün sonunda herkes sustu.')[0].title).toBe(''))
  it('EPUB üretir ve özel karakterleri kaçırır', async () => {
    const b = textToEpub('a < b & c', 'Ad "1"')
    const buf = await new Promise<ArrayBuffer>(ok => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.readAsArrayBuffer(b) })
    const f = unzipSync(new Uint8Array(buf))
    expect(new TextDecoder().decode(f['b0.xhtml'])).toContain('a &lt; b &amp; c')
  })
})

it('PDF aramasında satır sonları kelimeleri yapıştırmaz', () => {
  const { text, map } = joinLines([{ str: 'sıcak bir', hasEOL: true }, { str: 'öğle-' }, { str: '', hasEOL: true }, { str: 'den son' }])
  expect(text).toBe('sıcak bir öğleden son')
  expect(map[text.indexOf('ö')]).toBe(9)
  expect(map[text.indexOf('den')]).toBe(14)
})

it('notları Markdown olarak dışa aktarır', () => {
  const m = (o: Partial<Mark>): Mark => ({ id: '1', bookId: 'b', kind: 'line', loc: '', text: 't', note: '', color: 'altin', label: 'I', fraction: .1, createdAt: 0, updatedAt: 0, ...o })
  expect(notesToMarkdown({ title: 'Kitap', author: 'Yazar' }, [m({ fraction: .5, label: 'II', text: 'iki', note: 'notum' }), m({ text: 'bir' }), m({ deleted: true, text: 'yok' })]))
    .toBe('# Kitap\n\nYazar\n\n## I\n\n> bir\n\n%10\n\n## II\n\n> iki\n\nnotum\n\n%50\n')
  expect(safeName('a/b: c?')).toBe('a b  c')
})
