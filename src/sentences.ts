export interface Sentence { text: string; range: Range }

const BLOCK = new Set('ADDRESS ARTICLE ASIDE BLOCKQUOTE BODY CAPTION DD DIV DL DT FIGCAPTION FIGURE FOOTER H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TD TH TR UL'.split(' '))
const SKIP = new Set('SCRIPT STYLE RT RP TITLE NOSCRIPT'.split(' '))
const ABBR = /(?:^|[\s("“])(?:Dr|Prof|Doç|Av|Yrd|Öğr|Gör|Uzm|Sn|vb|vs|bkz|Bkz|çev|haz|yay|No|no|St|Mr|Mrs|Ms|[A-ZÇĞİÖŞÜ])\.\s*$/u

interface Piece { node: Text; start: number; from: number; len: number }

function segment(text: string, lang: string): [number, number][] {
  const out: [number, number][] = []
  let seg: Intl.Segmenter
  try { seg = new Intl.Segmenter(lang, { granularity: 'sentence' }) } catch { seg = new Intl.Segmenter('tr', { granularity: 'sentence' }) }
  for (const { index, segment: s } of seg.segment(text)) {
    const last = out[out.length - 1]
    const prev = last ? text.slice(last[0], last[1]) : ''
    // "Dr. Ahmet" gibi kısaltmalarda ve tek başına kalan noktalama işaretlerinde cümle bölünmez.
    if (last && (ABBR.test(prev) || !/[\p{L}\p{N}]/u.test(s) || !/[\p{L}\p{N}]/u.test(prev))) last[1] = index + s.length
    else out.push([index, index + s.length])
  }
  return out
}

/** Metni cümlelere ayırır; her cümlenin sayfadaki yerini (Range) de verir. */
export function sentencesFrom(root: Element, lang = 'tr', mode: 'blok' | 'pdf' = 'blok'): Sentence[] {
  const doc = root.ownerDocument
  const out: Sentence[] = []
  let text = '', pieces: Piece[] = []

  const at = (i: number, end: boolean): [Text, number] => {
    const p = end
      ? pieces.find(p => i > p.start && i <= p.start + p.len) ?? pieces[pieces.length - 1]
      : pieces.find(p => i >= p.start && i < p.start + p.len) ?? pieces[0]
    return [p.node, p.from + Math.max(0, Math.min(p.len, i - p.start))]
  }
  const flush = () => {
    if (/[\p{L}\p{N}]/u.test(text)) for (let [a, b] of segment(text, lang)) {
      while (a < b && /\s/.test(text[a])) a++
      while (b > a && /\s/.test(text[b - 1])) b--
      const s = text.slice(a, b).replace(/\s+/g, ' ')
      if (!/[\p{L}\p{N}]/u.test(s)) continue
      const range = doc.createRange()
      range.setStart(...at(a, false))
      range.setEnd(...at(b, true))
      out.push({ text: s, range })
    }
    text = ''; pieces = []
  }

  const walk = (el: Element) => {
    if (SKIP.has(el.tagName.toUpperCase())) return
    const tag = el.tagName.toUpperCase()
    const block = mode === 'blok' && BLOCK.has(tag)
    if (block) flush()
    if (tag === 'BR') { if (mode === 'blok') text += ' '; return }
    for (const n of el.childNodes) {
      if (n.nodeType === 1) walk(n as Element)
      else if (n.nodeType === 3 || n.nodeType === 4) {
        const t = n as Text, v = t.data
        if (!v) continue
        if (mode === 'pdf' && text) {
          // PDF satır sonlarında kelime tireyle bölünmüşse birleştirilir, değilse boşluk eklenir.
          if (/\p{L}-$/u.test(text) && /^\p{Ll}/u.test(v)) {
            text = text.slice(0, -1)
            pieces[pieces.length - 1].len--
          } else if (!/\s$/.test(text) && !/^\s/.test(v) && el.className !== 'tire') text += ' '
        }
        pieces.push({ node: t, start: text.length, from: 0, len: v.length })
        text += v
      }
    }
    if (block) flush()
  }
  walk(root)
  flush()
  return out
}

/** Uzun cümleler parçalanır: bazı tarayıcı sesleri uzun metinde yarıda kesiliyor. */
export function chunk(text: string, max = 180): string[] {
  const out: string[] = []
  let rest = text.trim()
  while (rest.length > max) {
    const head = rest.slice(0, max)
    let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': '), head.lastIndexOf(' – '))
    if (cut < max * 0.4) cut = head.lastIndexOf(' ')
    if (cut <= 0) cut = max - 1
    out.push(rest.slice(0, cut + 1).trim())
    rest = rest.slice(cut + 1).trim()
  }
  if (rest) out.push(rest)
  return out
}

/** Kitap yanlış dille etiketlenmiş olabilir; Türkçeye özgü harflerden anlaşılır. */
export function detectLang(sample: string, tagged: string): string {
  const letters = sample.match(/\p{L}/gu)?.length ?? 0
  if (letters > 60 && (sample.match(/[ğıĞİ]/g)?.length ?? 0) / letters > 0.02) return 'tr'
  const t = tagged.toLowerCase().split(/[-_]/)[0]
  return /^[a-z]{2,3}$/.test(t) ? t : 'tr'
}
