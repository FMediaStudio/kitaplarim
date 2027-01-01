/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Mark, SearchHit, Settings, TocItem } from '../types'
import { detectLang, sentencesFrom } from '../sentences'
import { families, lines, markColor, themes, type Engine, type EngineEvents } from './types'
import { loadPdfjs, pdfOptions } from './foliate'
import { blocksOf, buildText } from './pdfText'

export const MAX_PAGES = 20_000

interface Page { n: number; el: HTMLElement; w: number; h: number; scale: number; ready?: Promise<void>; text?: HTMLElement; overlay?: HTMLElement; cancel?: () => void; /** Metin görünümünde ölçülen boy. */ tall?: number; /** Yazısı olmayan (taranmış) sayfa: metin görünümünde de resmi gösterilir. */ picture?: boolean }
const MIN = .5, MAX = 3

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
/** Aralığın satır satır kutuları. Paragrafın tamamı seçiliyken tarayıcı bir de paragrafın kendi kutusunu verir; o alınmaz. */
function lineRects(range: Range): DOMRect[] {
  const root = range.commonAncestorContainer, out: DOMRect[] = []
  for (const n of root.nodeType === 3 ? [root as Text] : textNodes(root as Element)) {
    if (!range.intersectsNode(n)) continue
    const r = document.createRange()
    r.setStart(n, n === range.startContainer ? range.startOffset : 0)
    r.setEnd(n, n === range.endContainer ? range.endOffset : n.data.length)
    for (const b of r.getClientRects()) {
      if (b.width < 1) continue
      const last = out.at(-1), gap = last ? b.left - last.right : -1
      if (last && Math.abs(last.top - b.top) < 2 && Math.abs(last.height - b.height) < 2 && gap >= -1 && gap < b.height * .6) out[out.length - 1] = new DOMRect(last.left, last.top, b.right - last.left, last.height)
      else out.push(b)
    }
  }
  return out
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
  const inner = document.createElement('div')
  scroller.append(inner)
  host.append(scroller)

  let settings = initial, marks: Mark[] = [], hits = new Map<number, [number, number][]>(), alive = true
  let lang = detectLang('', tagged), current = 1, speakingPage = 1, spoken: [number, number, number] | null = null, selecting = false
  const toc: TocItem[] = []
  const flowing = () => settings.pdfView === 'metin'

  const first = (await pdf.getPage(1)).getViewport({ scale: 1 })
  const pages: Page[] = Array.from({ length: pdf.numPages }, (_, i) => {
    const el = document.createElement('div')
    el.className = 'pdf-page'
    el.dataset.n = String(i + 1)
    inner.append(el)
    return { n: i + 1, el, w: first.width, h: first.height, scale: 1 }
  })

  let space = 0
  const measure = () => { space = Math.min(scroller.clientWidth - (scroller.clientWidth > 700 ? 48 : 0), 900) }
  const size = (p: Page) => {
    const text = flowing() && !p.picture
    p.el.classList.toggle('yazi', text)
    if (text) {
      p.el.style.width = ''
      p.el.style.height = `${p.tall ?? Math.round(scroller.clientHeight * 1.2)}px`
      return
    }
    p.scale = space / p.w * (flowing() ? 1 : settings.zoom)
    p.el.style.width = `${p.w * p.scale}px`
    p.el.style.height = `${p.h * p.scale}px`
  }
  const rectsIn = (p: Page, r: Range, cls: string, color: string) => {
    const box = p.el.getBoundingClientRect()
    for (const b of lineRects(r)) {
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
    if (spoken?.[0] === p.n) { const r = rangeAt(p.text, spoken[1], spoken[2]); if (r) rectsIn(p, r, 'ses', themes[settings.theme].spoken) }
  }

  /** Sayfa boyu değişince okunan satır yerinde kalır. */
  const resize = (p: Page, change: () => void) => {
    const keep = place(), el = pages[keep.page - 1].el, top = scroller.scrollTop, was = el.offsetTop
    const end = top > 0 && top + scroller.clientHeight >= scroller.scrollHeight - 2
    change()
    if (end) scroller.scrollTop = scroller.scrollHeight
    else if (p.n < keep.page) scroller.scrollTop = top + el.offsetTop - was
    else if (p.n === keep.page) jump(keep.page, keep.ratio)
  }

  const render = (p: Page): Promise<void> => p.ready ??= draw(p)
  const draw = async (p: Page) => {
    let cancelled = false, task: any
    p.cancel = () => { cancelled = true; task?.cancel() }
    try { await drawPage(p, () => cancelled || !alive, t => { task = t }) } catch (e) { if (!cancelled) { p.ready = undefined; console.warn(e) } }
  }
  const drawPage = async (p: Page, stopped: () => boolean, started: (t: any) => void) => {
    const page = await pdf.getPage(p.n)
    if (stopped()) return
    const overlay = document.createElement('div')
    overlay.className = 'isaretler'
    if (flowing()) {
      const { items } = await page.getTextContent()
      if (stopped()) return
      if (items.some((i: any) => /[\p{L}\p{N}]/u.test(i.str ?? ''))) {
        const text = buildText(blocksOf(items))
        resize(p, () => { p.el.replaceChildren(overlay, text); p.el.style.height = 'auto'; p.tall = p.el.offsetHeight })
        p.text = text
        p.overlay = overlay
        paint(p)
        frame ||= requestAnimationFrame(update) // kısa sayfalarda ekranın altı boş kalmasın
        return
      }
      p.picture = true
      resize(p, () => size(p))
    }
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
    started(task)
    await task.promise
    if (stopped()) return
    const text = document.createElement('div')
    text.className = 'textLayer'
    text.style.setProperty('--total-scale-factor', String(p.scale))
    text.style.setProperty('--scale-factor', String(p.scale))
    p.el.replaceChildren(canvas, overlay, text)
    await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport }).render()
    if (stopped()) return
    p.text = text
    p.overlay = overlay
    paint(p)
  }

  /** keep: yenisi çizilene kadar eski görüntü kalır, sayfa yanıp sönmez. */
  const release = (p: Page, keep = false) => {
    p.cancel?.()
    p.ready = p.text = p.overlay = p.cancel = undefined
    const old = keep && p.el.querySelector('canvas')
    p.el.replaceChildren(...old ? [old] : [])
    if (p.tall && p.el.classList.contains('yazi')) p.el.style.height = `${p.tall}px`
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
  let frame = 0, spot = { page: 1, ratio: 0 }, width = scroller.clientWidth, rt = 0
  const update = () => {
    frame = 0
    if (!alive || pinch || rt || scroller.clientWidth !== width) return
    const { page, ratio } = spot = place()
    current = page
    let last = page + 2
    if (flowing()) while (last < pages.length && pages[last - 1].el.offsetTop < scroller.scrollTop + scroller.clientHeight * 2) last++
    const near = (n: number) => Math.abs(n - page)
    for (const p of pages) {
      if (p.n >= page - 2 && p.n <= last) render(p)
      else if (p.ready && near(p.n) > 6 && p.n !== speakingPage) release(p)
    }
    const end = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
    ev.onLocation({ loc: `pdf:${page}:${ratio.toFixed(3)}`, fraction: end ? 1 : (page - 1 + ratio) / pages.length, label: labelOf(page), page: `${end ? pages.length : page} / ${pages.length}` })
  }
  scroller.addEventListener('scroll', () => { frame ||= requestAnimationFrame(update) }, { passive: true })

  const refit = () => {
    measure()
    for (const p of pages) { release(p, !flowing() && Math.abs(p.n - current) <= 2); p.tall = undefined; size(p) }
  }
  // Yazı, yeni genişlik ya da tip gelince biz ölçemeden yeniden dizilir; bu yüzden son okunan yer kullanılır.
  const relayout = (keep = flowing() ? spot : place()) => {
    refit()
    jump(keep.page, keep.ratio)
    update()
  }
  const fontsIn = () => { if (flowing()) relayout() }
  document.fonts.addEventListener('loadingdone', fontsIn)

  /* ---------- iki parmakla büyütme ---------- */
  // Parmaklar ekrandayken görüntü yalnızca esnetilir; bırakılınca sayfa yeni boyda net çizilir.
  let pinch: { el: HTMLElement; rx: number; ry: number; x0: number; y0: number; x: number; y: number; k: number } | null = null, pinched = -1e9
  const pinchStart = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.pdf-page') ?? pages[place().page - 1].el
    const b = el.getBoundingClientRect(), i = inner.getBoundingClientRect()
    pinch = { el, rx: (x - b.left) / b.width, ry: (y - b.top) / b.height, x0: x, y0: y, x, y, k: 1 }
    inner.style.transformOrigin = `${x - i.left}px ${y - i.top}px`
  }
  const pinchMove = (x: number, y: number, k: number) => {
    if (!pinch) return
    pinch.x = x; pinch.y = y
    pinch.k = Math.min(MAX / settings.zoom, Math.max(MIN / settings.zoom, k))
    inner.style.transform = `translate(${x - pinch.x0}px,${y - pinch.y0}px) scale(${pinch.k})`
  }
  const pinchEnd = () => {
    if (!pinch) return
    const { el, rx, ry, x, y, k } = pinch
    let zoom = Math.round(settings.zoom * k * 100) / 100
    if (Math.abs(zoom - 1) < .07) zoom = 1
    pinch = null
    pinched = performance.now()
    inner.style.transform = inner.style.transformOrigin = ''
    const box = scroller.getBoundingClientRect(), changed = zoom !== settings.zoom
    if (changed) { settings = { ...settings, zoom }; refit() }
    scroller.scrollTop = el.offsetTop + ry * el.offsetHeight - (y - box.top)
    scroller.scrollLeft = el.offsetLeft + rx * el.offsetWidth - (x - box.left)
    update()
    if (changed) ev.onZoom(zoom)
  }
  const two = (e: TouchEvent) => { const [a, b] = e.touches; return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 } }
  let spread = 1
  scroller.addEventListener('touchstart', e => {
    if (flowing() || e.touches.length !== 2) return
    if (e.cancelable) e.preventDefault()
    const t = two(e)
    spread = t.d
    pinchStart(t.x, t.y)
  }, { passive: false })
  scroller.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length < 2) return
    if (e.cancelable) e.preventDefault()
    const t = two(e)
    pinchMove(t.x, t.y, t.d / spread)
  }, { passive: false })
  const lift = (e: TouchEvent) => { if (e.touches.length < 2) pinchEnd() }
  scroller.addEventListener('touchend', lift)
  scroller.addEventListener('touchcancel', lift)
  // Bilgisayarda dokunmatik yüzeyde iki parmak ya da Ctrl + tekerlek.
  let wheel = 0
  scroller.addEventListener('wheel', e => {
    if (!e.ctrlKey || flowing()) return
    e.preventDefault()
    if (!pinch) pinchStart(e.clientX, e.clientY)
    pinchMove(pinch!.x0, pinch!.y0, pinch!.k * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 200))
    clearTimeout(wheel)
    wheel = window.setTimeout(pinchEnd, 160)
  }, { passive: false })
  const ro = new ResizeObserver(() => {
    if (scroller.clientWidth === width) return
    width = scroller.clientWidth
    clearTimeout(rt)
    rt = window.setTimeout(() => { rt = 0; relayout() }, 120)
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
    if (getSelection()?.isCollapsed === false || performance.now() - pinched < 400) return
    if (p?.text) for (const m of marks) {
      const l = m.kind === 'line' ? parsePdfLoc(m.loc) : null
      if (l?.page !== p.n || l.from == null) continue
      const r = rangeAt(p.text, l.from, l.to!)
      if (r && lineRects(r).some(b => b.left <= e.clientX && b.right >= e.clientX && b.top <= e.clientY && b.bottom >= e.clientY)) return ev.onMark(m.loc)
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

  const spots = new WeakMap<Range, [number, number, number]>()
  const pageSentences = async (n: number) => {
    const p = pages[n - 1]
    speakingPage = n
    await render(p)
    if (!p.text) return []
    if (lang !== 'tr') lang = detectLang(p.text.textContent ?? '', lang)
    const list = sentencesFrom(p.text, lang, 'pdf')
    // Görünüm ya da boyut değişince sayfa yeniden çizilir; cümlenin yeri harf sırasıyla bulunur.
    for (const s of list) spots.set(s.range, [n, offsetOf(p.text, s.range.startContainer, s.range.startOffset), offsetOf(p.text, s.range.endContainer, s.range.endOffset)])
    return list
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
      const was = settings, keep = place()
      settings = s
      scroller.dataset.tema = s.theme
      scroller.dataset.gorunum = s.pdfView
      const css = { '--pdf-zemin': themes[s.theme].bg, '--pdf-yazi': themes[s.theme].ink, '--pdf-boy': `${s.size}px`, '--pdf-aralik': lines[s.line], '--pdf-tip': families[s.font] || families.atkinson }
      for (const [k, v] of Object.entries(css)) scroller.style.setProperty(k, String(v))
      if (s.pdfView !== was.pdfView || (flowing() ? s.size !== was.size || s.line !== was.line || s.font !== was.font : s.zoom !== was.zoom)) relayout(keep)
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
      spoken = r && spots.get(r) || null
      pages.forEach(p => { if (p.text) paint(p) })
      const text = spoken && pages[spoken[0] - 1].text, at = text && rangeAt(text, spoken![1], spoken![2])
      if (!at || pinch) return
      const b = at.getBoundingClientRect(), h = scroller.getBoundingClientRect()
      if (b.top < h.top || b.bottom > h.bottom - 90) scroller.scrollTop = Math.max(pages[speakingPage - 1].el.offsetTop, scroller.scrollTop + b.top - h.top - h.height * .2)
    },
    destroy() {
      alive = false
      ro.disconnect()
      clearTimeout(rt)
      clearTimeout(wheel)
      document.fonts.removeEventListener('loadingdone', fontsIn)
      document.removeEventListener('selectionchange', onSelection)
      pages.forEach(p => release(p))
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
      else out += (out && !/\s$/.test(out) && !/^\s/.test(v) && n.parentElement?.className !== 'tire' ? ' ' : '') + v
    }
    sum += n.data.length
  }
  return out.replace(/\s+/g, ' ').trim()
}
