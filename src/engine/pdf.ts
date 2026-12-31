/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Mark, SearchHit, Settings, TocItem } from '../types'
import { detectLang, sentencesFrom } from '../sentences'
import { markColor, themes, type Engine, type EngineEvents } from './types'
import { loadPdfjs, pdfOptions } from './foliate'

export const MAX_PAGES = 20_000

interface Page { n: number; el: HTMLElement; w: number; h: number; scale: number; ready?: Promise<void>; text?: HTMLElement; overlay?: HTMLElement; cancel?: () => void }

export const parsePdfLoc = (loc: string) => {
  const m = loc.match(/^pdf:(\d+)(?::(\d+)-(\d+)|:([\d.]+))?$/)
  return m ? { page: +m[1], from: m[2] ? +m[2] : null, to: m[3] ? +m[3] : null, ratio: m[4] ? +m[4] : 0 } : null
}

function textNodes(root: Element): Text[] {
  const w = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT), out: Text[] = []
  while (w.nextNode()) out.push(w.currentNode as Text)
  return out
}
function rangeAt(root: Element, from: number, to: number): Range | null {
  const r = document.createRange()
  let sum = 0, started = false
  for (const n of textNodes(root)) {
    const end = sum + n.data.length
    if (!started && from < end) { r.setStart(n, Math.max(0, from - sum)); started = true }
    if (started && to <= end) { r.setEnd(n, to - sum); return r }
    sum = end
  }
  return null
}
function offsetOf(root: Element, node: Node, offset: number): number {
  const r = document.createRange()
  r.selectNodeContents(root)
  r.setEnd(node, offset)
  return textNodes(root).reduce((s, n) => !r.intersectsNode(n) ? s : s + (n === r.endContainer ? r.endOffset : n.data.length), 0)
}
const fold = (s: string) => s.toLocaleLowerCase('tr')

/** Satır sonlarını boşluğa çevirir, tireyle bölünen kelimeyi birleştirir; map her harfin sayfadaki sırasıdır. */
export function joinLines(items: { str?: string; hasEOL?: boolean }[]): { text: string; map: number[] } {
  let text = '', at = 0
  const map: number[] = []
  items.forEach((it, k) => {
    const s = it.str ?? ''
    for (let i = 0; i < s.length; i++) { text += s[i]; map.push(at + i) }
    at += s.length
    if (!it.hasEOL || !text || /\s$/.test(text)) return
    const next = items.slice(k + 1).find(x => x.str)?.str ?? ''
    if (/\p{L}-$/u.test(text) && /^\p{Ll}/u.test(next)) { text = text.slice(0, -1); map.pop() }
    else { text += ' '; map.push(at) }
  })
  map.push(at)
  return { text, map }
}

export async function openPdf(host: HTMLElement, file: File, ev: EngineEvents, initial: Settings, tagged: string): Promise<Engine> {
  const pdfjs = await loadPdfjs()
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...pdfOptions() }).promise
  if (pdf.numPages > MAX_PAGES) { pdf.destroy(); throw new Error('PDF çok uzun') }
  const scroller = document.createElement('div')
  scroller.className = 'pdf'
  scroller.tabIndex = -1
  host.append(scroller)

  let settings = initial, marks: Mark[] = [], hits = new Map<number, [number, number][]>(), alive = true
  let lang = detectLang('', tagged), current = 1, speakingPage = 1, spoken: Range | null = null, selecting = false
  const toc: TocItem[] = []

  const first = (await pdf.getPage(1)).getViewport({ scale: 1 })
  const pages: Page[] = Array.from({ length: pdf.numPages }, (_, i) => {
    const el = document.createElement('div')
    el.className = 'pdf-page'
    el.dataset.n = String(i + 1)
    scroller.append(el)
    return { n: i + 1, el, w: first.width, h: first.height, scale: 1 }
  })

  let space = 0
  const measure = () => { space = Math.min(scroller.clientWidth - (scroller.clientWidth > 700 ? 48 : 0), 900) }
  const size = (p: Page) => {
    p.scale = space / p.w * settings.zoom
    p.el.style.width = `${p.w * p.scale}px`
    p.el.style.height = `${p.h * p.scale}px`
  }
  const rectsIn = (p: Page, r: Range, cls: string, color: string) => {
    const box = p.el.getBoundingClientRect()
    for (const b of r.getClientRects()) {
      if (b.width < 1) continue
      const d = document.createElement('i')
      d.className = cls
      d.style.cssText = `left:${b.left - box.left}px;top:${cls === 'cizgi' ? b.bottom - box.top - b.height * .4 : b.top - box.top}px;width:${b.width}px;height:${b.height * (cls === 'cizgi' ? .36 : 1)}px;background:${color}`
      p.overlay!.append(d)
    }
  }
  const paint = (p: Page) => {
    if (!p.overlay || !p.text) return
    p.overlay.replaceChildren()
    for (const m of marks) {
      const l = m.kind === 'line' ? parsePdfLoc(m.loc) : null
      if (l?.page !== p.n || l.from == null) continue
      const r = rangeAt(p.text, l.from, l.to!)
      if (r) rectsIn(p, r, 'cizgi', markColor(m.color, settings.theme))
    }
    for (const [a, b] of hits.get(p.n) ?? []) { const r = rangeAt(p.text, a, b); if (r) rectsIn(p, r, 'bulunan', themes[settings.theme].spoken) }
    if (spoken && p.text.contains(spoken.startContainer)) rectsIn(p, spoken, 'ses', themes[settings.theme].spoken)
  }

  const render = (p: Page): Promise<void> => p.ready ??= (async () => {
    const page = await pdf.getPage(p.n)
    if (!alive) return
    const base = page.getViewport({ scale: 1 })
    if (base.width !== p.w || base.height !== p.h) {
      const keep = place()
      p.w = base.width; p.h = base.height
      size(p)
      if (p.n < current) jump(keep.page, keep.ratio)
    }
    const viewport = page.getViewport({ scale: p.scale })
    const dpr = Math.min(devicePixelRatio || 1, 2.5, Math.sqrt(16e6 / (viewport.width * viewport.height)))
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width * dpr)
    canvas.height = Math.floor(viewport.height * dpr)
    const task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport, transform: [dpr, 0, 0, dpr, 0, 0] })
    let cancelled = false
    p.cancel = () => { cancelled = true; task.cancel() }
    try { await task.promise } catch (e) { if (cancelled) return; throw e }
    const text = document.createElement('div')
    text.className = 'textLayer'
    text.style.setProperty('--total-scale-factor', String(p.scale))
    text.style.setProperty('--scale-factor', String(p.scale))
    const overlay = document.createElement('div')
    overlay.className = 'isaretler'
    p.el.replaceChildren(canvas, overlay, text)
    await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport }).render()
    if (cancelled) return
    p.text = text
    p.overlay = overlay
    paint(p)
  })().catch(e => { p.ready = undefined; console.warn(e) })

  const release = (p: Page) => {
    p.cancel?.()
    p.ready = p.text = p.overlay = p.cancel = undefined
    p.el.replaceChildren()
  }

  const place = () => {
    const y = scroller.scrollTop + 1
    let lo = 0, hi = pages.length - 1
    while (lo < hi) { const m = (lo + hi + 1) >> 1; pages[m].el.offsetTop <= y ? lo = m : hi = m - 1 }
    const el = pages[lo].el
    return { page: lo + 1, ratio: Math.min(.999, Math.max(0, (y - el.offsetTop) / (el.offsetHeight || 1))) }
  }
  const jump = (page: number, ratio = 0) => {
    const el = pages[Math.min(pages.length, Math.max(1, page)) - 1].el
    scroller.scrollTop = page <= 1 && !ratio ? 0 : el.offsetTop + ratio * el.offsetHeight
  }
  const labelOf = (page: number) => {
    let l = ''
    for (const t of toc) { const at = tocPages.get(t.href); if (at && at <= page) l = t.label }
    return l || `Sayfa ${page}`
  }
  const tocPages = new Map<string, number>()
  let frame = 0
  const update = () => {
    frame = 0
    if (!alive) return
    const { page, ratio } = place()
    current = page
    const near = (n: number) => Math.abs(n - page)
    for (const p of pages) {
      if (near(p.n) <= 2) render(p)
      else if (p.ready && near(p.n) > 6 && p.n !== speakingPage) release(p)
    }
    const end = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
    ev.onLocation({ loc: `pdf:${page}:${ratio.toFixed(3)}`, fraction: end ? 1 : (page - 1 + ratio) / pages.length, label: labelOf(page), page: `${end ? pages.length : page} / ${pages.length}` })
  }
  scroller.addEventListener('scroll', () => { frame ||= requestAnimationFrame(update) }, { passive: true })

  const relayout = () => {
    const keep = place()
    measure()
    for (const p of pages) { release(p); size(p) }
    jump(keep.page, keep.ratio)
    update()
  }
  let width = scroller.clientWidth, rt = 0
  const ro = new ResizeObserver(() => {
    if (scroller.clientWidth === width) return
    width = scroller.clientWidth
    clearTimeout(rt)
    rt = window.setTimeout(relayout, 120)
  })
  ro.observe(scroller)

  const pageOf = (n: Node | null) => {
    const el = (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>('.pdf-page')
    return el && scroller.contains(el) ? pages[+el.dataset.n! - 1] : null
  }
  let st = 0
  const onSelection = () => {
    clearTimeout(st)
    st = window.setTimeout(() => {
      const sel = getSelection()
      const p = sel?.rangeCount && !sel.isCollapsed ? pageOf(sel.getRangeAt(0).startContainer) : null
      if (!p?.text) { if (selecting) { selecting = false; ev.onSelect(null) } return }
      const r = sel!.getRangeAt(0)
      const from = offsetOf(p.text, r.startContainer, r.startOffset)
      // Seçim sayfayı aşıyorsa başladığı sayfanın sonunda biter.
      const to = p.text.contains(r.endContainer) ? offsetOf(p.text, r.endContainer, r.endOffset) : p.text.textContent!.length
      const text = sentencesText(p.text, from, to)
      if (!text || to <= from) return
      selecting = true
      ev.onSelect({ loc: `pdf:${p.n}:${from}-${to}`, text, label: labelOf(p.n), fraction: (p.n - 1) / pages.length })
    }, 300)
  }
  document.addEventListener('selectionchange', onSelection)
  let hadSelection = false
  scroller.addEventListener('pointerdown', () => { hadSelection = selecting })
  scroller.addEventListener('click', e => {
    e.preventDefault() // Android Chrome dokunulan kelimeyi aramaya kalkmasın
    const p = pageOf(e.target as Node)
    if (getSelection()?.isCollapsed === false) return
    if (p?.text) for (const m of marks) {
      const l = m.kind === 'line' ? parsePdfLoc(m.loc) : null
      if (l?.page !== p.n || l.from == null) continue
      const r = rangeAt(p.text, l.from, l.to!)
      if (r && Array.from(r.getClientRects()).some(b => b.left <= e.clientX && b.right >= e.clientX && b.top <= e.clientY && b.bottom >= e.clientY)) return ev.onMark(m.loc)
    }
    if (!hadSelection) ev.onTap('orta')
  })

  const flat = (await pdf.getOutline().catch(() => null)) as any[] | null
  const addToc = async (items: any[], depth: number) => {
    for (const it of items) {
      try {
        const dest = typeof it.dest === 'string' ? await pdf.getDestination(it.dest) : it.dest
        if (dest) { const n = await pdf.getPageIndex(dest[0]) + 1, href = `pdf:${n}`; if (!tocPages.has(href)) tocPages.set(href, n); toc.push({ label: String(it.title).trim(), href, depth }) }
      } catch { /* hedefi bozuk başlık atlanır */ }
      if (depth < 3) await addToc(it.items ?? [], depth + 1)
    }
  }
  if (flat) await addToc(flat, 0)

  const pageSentences = async (n: number) => {
    const p = pages[n - 1]
    speakingPage = n
    await render(p)
    if (!p.text) return []
    if (lang !== 'tr') lang = detectLang(p.text.textContent ?? '', lang)
    return sentencesFrom(p.text, lang, 'pdf')
  }

  const engine: Engine = {
    kind: 'pdf', toc,
    get lang() { return lang },
    async start(loc) {
      engine.apply(settings)
      measure()
      pages.forEach(size)
      const l = loc ? parsePdfLoc(loc) : null
      jump(l?.page ?? 1, l?.ratio ?? 0)
      update()
      await render(pages[current - 1])
      jump(l?.page ?? 1, l?.ratio ?? 0)
    },
    async goTo(t) {
      const l = parsePdfLoc(t)
      if (!l) return
      jump(l.page, l.ratio)
      const p = pages[l.page - 1]
      if (l.from == null || !p) return
      await render(p)
      const b = p.text && rangeAt(p.text, l.from, l.to!)?.getBoundingClientRect()
      if (b) scroller.scrollTop = Math.max(p.el.offsetTop, scroller.scrollTop + b.top - scroller.getBoundingClientRect().top - scroller.clientHeight * .3)
    },
    async goToFraction(f) { const x = f * pages.length, n = Math.min(pages.length, Math.floor(x) + 1); jump(n, x - n + 1) },
    shows(loc) {
      const l = parsePdfLoc(loc), el = l && pages[l.page - 1]?.el
      if (!el) return false
      const y = el.offsetTop + l.ratio * el.offsetHeight - scroller.scrollTop
      return y >= -4 && y < scroller.clientHeight * .85
    },
    nudge: n => scroller.scrollBy({ top: n * 80 }),
    next: () => scroller.scrollBy({ top: scroller.clientHeight * .9 }),
    prev: () => scroller.scrollBy({ top: -scroller.clientHeight * .9 }),
    apply(s) {
      const zoomed = s.zoom !== settings.zoom
      settings = s
      scroller.dataset.tema = s.theme
      if (zoomed) relayout()
      pages.forEach(paint)
    },
    setMarks(m) { marks = m; pages.forEach(paint) },
    clearSelection() { selecting = false; getSelection()?.removeAllRanges() },
    async *search(q, signal, progress): AsyncGenerator<SearchHit> {
      hits = new Map()
      const needle = fold(q)
      for (const p of pages) {
        if (signal.aborted || !alive) return
        progress(p.n / pages.length)
        const { text: raw, map } = joinLines((await (await pdf.getPage(p.n)).getTextContent()).items)
        const hay = fold(raw), found: [number, number][] = []
        for (let i = hay.indexOf(needle); i > -1; i = hay.indexOf(needle, i + needle.length)) {
          const to = i + needle.length
          const a = map[i], b = map[to - 1] + 1
          found.push([a, b])
          yield { loc: `pdf:${p.n}:${a}-${b}`, pre: raw.slice(Math.max(0, i - 50), i), match: raw.slice(i, to), post: raw.slice(to, to + 50), label: `Sayfa ${p.n}` }
        }
        if (found.length) { hits.set(p.n, found); paint(p) }
      }
    },
    async showHit(loc) {
      const l = parsePdfLoc(loc)
      if (l?.from != null && !hits.get(l.page)?.some(h => h[0] === l.from)) hits.set(l.page, [[l.from, l.to!]])
      await engine.goTo(loc)
      if (l && pages[l.page - 1]) paint(pages[l.page - 1])
    },
    clearSearch() { hits = new Map(); pages.forEach(paint) },
    async sentences(fromLoc) {
      const l = fromLoc ? parsePdfLoc(fromLoc) : null
      const n = l?.page ?? current
      const list = await pageSentences(n)
      const p = pages[n - 1]
      const at = l?.from != null && p.text ? rangeAt(p.text, l.from, l.to!) : null
      const top = scroller.getBoundingClientRect().top
      const from = list.findIndex(s => at ? s.range.comparePoint(at.startContainer, at.startOffset) <= 0 : s.range.getBoundingClientRect().bottom > top + 4)
      return { list, from: from < 0 ? list.length : from }
    },
    async moreSentences() {
      while (speakingPage < pages.length) {
        const list = await pageSentences(speakingPage + 1)
        if (list.length) return list
      }
      return null
    },
    highlight(r) {
      spoken = r
      pages.forEach(p => { if (p.text) paint(p) })
      if (!r) return
      const b = r.getBoundingClientRect(), h = scroller.getBoundingClientRect()
      if (b.top < h.top || b.bottom > h.bottom - 90) scroller.scrollTop = Math.max(pages[speakingPage - 1].el.offsetTop, scroller.scrollTop + b.top - h.top - h.height * .2)
    },
    destroy() {
      alive = false
      ro.disconnect()
      document.removeEventListener('selectionchange', onSelection)
      pages.forEach(release)
      scroller.remove()
      pdf.destroy()
    },
  }
  return engine
}

/** Satırlara bölünmüş PDF metnini okunur hale getirir (boşluk ve tire birleştirme). */
function sentencesText(root: Element, from: number, to: number): string {
  let sum = 0, out = ''
  for (const n of textNodes(root)) {
    const a = Math.max(from, sum) - sum, b = Math.min(to, sum + n.data.length) - sum
    if (b > a) {
      const v = n.data.slice(a, b)
      if (/\p{L}-$/u.test(out) && /^\p{Ll}/u.test(v)) out = out.slice(0, -1) + v
      else out += (out && !/\s$/.test(out) && !/^\s/.test(v) ? ' ' : '') + v
    }
    sum += n.data.length
  }
  return out.replace(/\s+/g, ' ').trim()
}
