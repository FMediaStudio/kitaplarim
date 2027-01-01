/** PDF sayfasındaki yazıyı paragraflara ayırır. Harflerin sırası değişmez; çizgi ve arama yerleri iki görünümde de aynı kalır. */
export interface PdfItem { str?: string; hasEOL?: boolean; transform?: number[]; width?: number; height?: number }
export type Join = '' | 'bosluk' | 'tire'
export interface Block { kind: 'metin' | 'baslik' | 'gizli'; parts: { text: string; join: Join }[] }

interface Line { items: string[]; text: string; x: number; right: number; y: number; h: number }

const ENDS = /[.!?…:;]["'”’»)\]]*$/
const quantile = (v: number[], q: number) => v.length ? [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) * q)] : 0

function linesOf(items: PdfItem[]): Line[] {
  const lines: Line[] = []
  let l: Line | null = null
  for (const it of items) {
    if (it.str === undefined) continue
    l ??= { items: [], text: '', x: Infinity, right: -Infinity, y: 0, h: 0 }
    l.items.push(it.str)
    l.text += it.str
    if (it.str.trim()) {
      const t = it.transform ?? [1, 0, 0, 1, 0, 0], h = it.height || Math.hypot(t[2], t[3])
      if (!l.h) l.y = t[5]
      l.x = Math.min(l.x, t[4]); l.right = Math.max(l.right, t[4] + (it.width ?? 0)); l.h = Math.max(l.h, h)
    }
    if (it.hasEOL) { lines.push(l); l = null }
  }
  if (l) lines.push(l)
  // Boş satırların harfi yoktur ama boşlukları sırayı bozmasın diye önceki satıra eklenir.
  const out: Line[] = []
  for (const x of lines) {
    if (x.text.trim() || !out.length) out.push(x)
    else out[out.length - 1].items.push(...x.items)
  }
  return out
}

export function blocksOf(items: PdfItem[]): Block[] {
  const lines = linesOf(items)
  if (!lines.length) return []
  const weighted = lines.flatMap(l => Array<number>(Math.ceil(l.text.length / 10)).fill(l.h))
  const body = quantile(weighted, .5) || 1
  const gap = quantile(lines.slice(1).map((l, i) => lines[i].y - l.y).filter(d => d > body * .5 && d < body * 4), .3) || body * 1.3
  const edge = Math.max(...lines.map(l => l.right))
  const number = (l: Line) => /^[\s–—-]*\d{1,4}[\s–—-]*$/.test(l.text)

  const splits = (a: Line, b: Line) => {
    if (Math.abs(a.h - b.h) > .15 * Math.max(a.h, b.h)) return true
    const text = b.text.trim(), ended = ENDS.test(a.text.trim()), down = a.y - b.y
    if (/^[•▪●◦‣]/.test(text)) return true
    if (down > gap * 1.35) return true
    if (!ended) return false
    if (down < -body) return true // yeni sütun
    if (b.x > a.x + body * .8 || /^(?:[–—-]|\d{1,3}[.)])\s/.test(text)) return true
    return a.right < edge - body * 4 && /^["'“‘«(]?[\p{Lu}\p{N}]/u.test(text)
  }

  const blocks: Block[] = []
  lines.forEach((l, i) => {
    const prev = lines[i - 1], hidden = (i === 0 || i === lines.length - 1) && lines.length > 1 && number(l)
    const fresh = !prev || hidden || blocks[blocks.length - 1].kind === 'gizli' || splits(prev, l)
    if (fresh) blocks.push({ kind: hidden ? 'gizli' : l.h > body * 1.18 && l.text.length < 160 ? 'baslik' : 'metin', parts: [] })
    else {
      const last = blocks[blocks.length - 1].parts.at(-1)
      if (last) last.join = /\p{L}-$/u.test(prev.text) && last.text.endsWith('-') && /^\p{Ll}/u.test(l.text) ? 'tire' : 'bosluk'
    }
    for (const text of l.items) if (text) blocks[blocks.length - 1].parts.push({ text, join: '' })
  })
  return blocks
}

/** Satır sonu boşluğu ve gizlenen tire CSS iledir: yazının kendisi PDF'tekiyle harfi harfine aynı kalır. */
export function buildText(blocks: Block[]): HTMLElement {
  const root = document.createElement('div')
  root.className = 'pdf-metin'
  for (const b of blocks) {
    const el = document.createElement('p')
    if (b.kind !== 'metin') el.className = b.kind
    for (const { text, join } of b.parts) {
      el.append(join === 'tire' ? text.slice(0, -1) : text)
      if (!join) continue
      const s = document.createElement('span')
      s.className = join
      if (join === 'tire') s.textContent = '-'
      el.append(s)
    }
    root.append(el)
  }
  return root
}
