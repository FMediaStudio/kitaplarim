/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Mark, SearchHit, Settings, TocItem } from '../types'
import { detectLang, sentencesFrom, type Sentence } from '../sentences'
import { markColor, themes, type Engine, type EngineEvents } from './types'
import { loadFoliate, loadOverlayer, plain } from './foliate'
import { cleanUrl } from './sanitize'

const lines = { dar: 1.4, orta: 1.6, genis: 1.9 }
const families = {
  atkinson: "'Atkinson Hyperlegible Next', Verdana, sans-serif",
  literata: "Literata, Georgia, serif",
  kitap: '',
}
const face = (name: string, file: string) => (['latin', 'latin-ext'] as const).flatMap(sub => (['normal', 'italic'] as const).map(style =>
  `@font-face{font-family:${name};font-style:${style};font-weight:200 900;font-display:swap;src:url("${new URL(`fonts/${file}-${sub}-${style}.woff2`, document.baseURI).href}") format("woff2");unicode-range:${sub === 'latin'
    ? 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122'
    : 'U+0100-0130,U+0132-0151,U+0154-02BA,U+1E00-1E9F,U+20A0-20AB,U+20AD-20CF'}}`)).join('')

export function bookCss(s: Settings): string {
  const t = themes[s.theme], fam = families[s.font]
  return `${face("'Atkinson Hyperlegible Next'", 'atkinson-hyperlegible-next')}${face('Literata', 'literata')}
html{font-size:${s.size}px!important;color:${t.ink}!important;background:none!important;color-scheme:${t.dark ? 'dark' : 'light'}}
body{background:none!important;color:inherit!important;font-size:1em}
${fam ? `html,body,p,li,dd,dt,blockquote,div,span,a,td,th,h1,h2,h3,h4,h5,h6,em,i,b,strong{font-family:${fam}!important}` : ''}
p,li,dd,blockquote,div{line-height:${lines[s.line]}!important;hanging-punctuation:allow-end last;widows:2;orphans:2}
p,li,blockquote,dd{hyphens:manual}
a:any-link{color:inherit;text-decoration-color:currentColor}
img,svg,video{max-width:100%}
pre{white-space:pre-wrap!important}
${s.theme === 'beyaz' ? '' : '*{color:inherit!important;background-color:transparent!important;border-color:currentColor}'}
::selection{background:${s.theme === 'gece' ? '#2f5288' : t.dark ? '#3f5f91' : '#b9cdeb'}}`
}

export async function openEpub(host: HTMLElement, file: File, ev: EngineEvents, initial: Settings, tagged: string): Promise<Engine> {
  await loadFoliate()
  const { Overlayer } = await loadOverlayer()
  const view: any = document.createElement('foliate-view')
  view.style.cssText = 'position:absolute;inset:0;display:block'
  host.append(view)
  await view.open(file)
  const { book, renderer } = view
  for (const s of book.sections) {
    if (!s?.load) continue
    const { load, unload } = s
    let raw: string | undefined, clean: Promise<string> | undefined
    s.load = async () => {
      const url = await load.call(s)
      if (typeof url !== 'string') return url
      if (url !== raw) { raw = url; clean = cleanUrl(url) }
      return clean
    }
    s.unload = () => { clean?.then(u => URL.revokeObjectURL(u), () => {}); raw = clean = undefined; return unload?.call(s) }
  }

  let settings = initial
  let marks: Mark[] = []
  let shown = new Map<string, string>()
  let last: any = null
  let selecting = false
  let hit: { value: string } | null = null
  let lang = detectLang('', plain(book.metadata?.language) || tagged)

  const toc: TocItem[] = []
  const addToc = (items: any[], depth: number) => { for (const t of items ?? []) { if (t.href) toc.push({ label: plain(t.label) || 'Bölüm', href: t.href, depth }); addToc(t.subitems, depth + 1) } }
  addToc(book.toc, 0)

  const contents = () => renderer.getContents()[0] as { doc: Document; index: number; overlayer: any } | undefined
  const line = (rects: DOMRect[], { color }: { color: string }) => {
    const g = Overlayer.highlight(Array.from(rects, r => ({ left: r.left, width: r.width, top: r.bottom - r.height * .4, height: r.height * .34 })), { color })
    const dark = themes[settings.theme].dark
    g.style.opacity = '1'
    g.style.mixBlendMode = dark ? 'lighten' : 'multiply'
    return g
  }
  const spoken = (rects: DOMRect[], { color }: { color: string }) => {
    const g = Overlayer.highlight(rects, { color }), dark = themes[settings.theme].dark
    g.style.opacity = '1'
    g.style.mixBlendMode = dark ? 'lighten' : 'multiply'
    return g
  }
  const indexOf = (loc: string): number => { try { return view.resolveCFI(loc).index } catch { return -1 } }
  const paint = () => {
    const c = contents()
    if (!c?.overlayer) return
    const want = new Map(marks.filter(m => m.kind === 'line' && indexOf(m.loc) === c.index).map(m => [m.loc, m.color as string]))
    for (const loc of shown.keys()) if (!want.has(loc)) view.deleteAnnotation({ value: loc })
    for (const [loc, color] of want) if (shown.get(loc) !== color) view.addAnnotation({ value: loc, color })
    shown = want
  }
  view.addEventListener('draw-annotation', (e: any) => e.detail.draw(line, { color: markColor(e.detail.annotation.color, settings.theme) }))
  // Bu olay geldiğinde katman henüz takılmamış olur; bir sonraki adımda çizilir.
  view.addEventListener('create-overlay', () => { shown = new Map(); queueMicrotask(paint); setTimeout(paint, 0) })

  view.addEventListener('load', ({ detail: { doc, index } }: any) => {
    if (lang !== 'tr') lang = detectLang(doc.body?.textContent?.slice(0, 6000) ?? '', lang)
    let timer = 0, hadSelection = false, moved = 0, down = { x: 0, y: 0 }
    const report = () => {
      const sel = doc.getSelection() as Selection | null
      const text = sel && sel.rangeCount && !sel.isCollapsed ? sel.toString().trim() : ''
      if (!text) { if (selecting) { selecting = false; ev.onSelect(null) } return }
      selecting = true
      const range = sel!.getRangeAt(0)
      ev.onSelect({ loc: view.getCFI(index, range), text, label: last?.tocItem?.label ?? '', fraction: last?.fraction ?? 0 })
    }
    doc.addEventListener('selectionchange', () => { clearTimeout(timer); timer = window.setTimeout(report, 300) })
    doc.addEventListener('pointerdown', (e: PointerEvent) => { hadSelection = selecting; moved = 0; down = { x: e.screenX, y: e.screenY } })
    doc.addEventListener('pointermove', (e: PointerEvent) => { moved = Math.max(moved, Math.hypot(e.screenX - down.x, e.screenY - down.y)) })
    doc.addEventListener('click', (e: MouseEvent) => {
      if ((e.target as Element)?.closest?.('a[href]')) return
      e.preventDefault() // Android Chrome dokunulan kelimeyi aramaya kalkmasın
      if (moved > 10) return
      const sel = doc.getSelection()
      if (sel && !sel.isCollapsed) return
      const touched = marks.find(m => {
        if (m.kind !== 'line' || !shown.has(m.loc)) return false
        try {
          const r: Range = view.resolveCFI(m.loc).anchor(doc)
          return Array.from(r.getClientRects()).some(b => b.left <= e.x && b.right >= e.x && b.top <= e.y && b.bottom >= e.y)
        } catch { return false }
      })
      if (touched) return ev.onMark(touched.loc)
      if (hadSelection) return
      const box = host.getBoundingClientRect()
      const x = e.x + (doc.defaultView!.frameElement as HTMLElement).getBoundingClientRect().left - box.left
      const zone = x / box.width
      ev.onTap(settings.flow === 'kaydir' ? 'orta' : zone < .25 ? 'sol' : zone > .75 ? 'sag' : 'orta')
    })
    doc.addEventListener('keydown', ev.onKey)
    doc.addEventListener('touchmove', ev.onInput, { passive: true })
    let wheel = 0
    doc.addEventListener('wheel', (e: WheelEvent) => {
      ev.onInput()
      if (settings.flow === 'kaydir' || e.ctrlKey || Math.abs(e.deltaY) < 8 || e.timeStamp - wheel < 350) return
      wheel = e.timeStamp
      e.deltaY > 0 ? view.next() : view.prev()
    }, { passive: true })
  })
  // Kitap sayfasının çevresindeki boşluğa dokunmak da sayfa çevirir.
  const margin = (e: MouseEvent) => {
    if (selecting) return
    const b = host.getBoundingClientRect(), zone = (e.clientX - b.left) / b.width
    ev.onTap(settings.flow === 'kaydir' ? 'orta' : zone < .25 ? 'sol' : zone > .75 ? 'sag' : 'orta')
  }
  view.addEventListener('click', margin)
  // Chrome, kitabın kenarındaki birkaç piksele parmakla dokunulunca olayı sayfanın köküne gönderir ve tıklama üretmez.
  const root = document.documentElement
  let edge: { x: number; y: number; t: number } | null = null
  const edgeDown = (e: PointerEvent) => { edge = e.target === root && e.isPrimary ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null }
  const edgeUp = (e: PointerEvent) => {
    const d = edge
    edge = null
    if (!d || e.target !== root || e.timeStamp - d.t > 500 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return
    if (document.elementFromPoint(e.clientX, e.clientY) === view) margin(e)
  }
  addEventListener('pointerdown', edgeDown)
  addEventListener('pointerup', edgeUp)
  view.addEventListener('link', () => ev.onJump())
  view.addEventListener('external-link', (e: any) => {
    e.preventDefault()
    const href = String(e.detail.href_)
    if (/^https?:/i.test(href)) ev.onLink(href)
  })
  view.addEventListener('relocate', ({ detail }: any) => {
    last = detail
    ev.onLocation({ loc: detail.cfi, fraction: Math.min(1, Math.max(0, detail.fraction ?? 0)), label: plain(detail.tocItem?.label) })
  })

  const inView = (r: Range) => {
    const f = (r.startContainer.ownerDocument!.defaultView!.frameElement as HTMLElement).getBoundingClientRect()
    const b = Array.from(r.getClientRects()).find(b => b.width > 0), h = host.getBoundingClientRect()
    return !!b && b.left + f.left >= h.left - 1 && b.left + f.left < h.right && b.top + f.top >= h.top - 1 && b.bottom + f.top <= h.bottom + 1
  }

  const engine: Engine = {
    kind: 'metin', toc,
    get lang() { return lang },
    async start(loc) {
      engine.apply(settings)
      await view.init(loc && indexOf(loc) >= 0 ? { lastLocation: loc } : {})
    },
    async goTo(t) { await view.goTo(t) },
    goToFraction: f => view.goToFraction(f),
    shows(loc) {
      const c = contents()
      try { const { index, anchor } = view.resolveCFI(loc); return !!c && index === c.index && inView(anchor(c.doc)) } catch { return false }
    },
    nudge: n => { if (settings.flow === 'kaydir') n > 0 ? view.next(80) : view.prev(80) },
    next: () => view.next(),
    prev: () => view.prev(),
    apply(s) {
      settings = s
      view.dataset.flow = s.flow
      renderer.setAttribute('flow', s.flow === 'kaydir' ? 'scrolled' : 'paginated')
      renderer.setAttribute('margin', '36px')
      renderer.setAttribute('gap', '7%')
      renderer.setAttribute('max-inline-size', `${Math.round(s.size * 34)}px`)
      renderer.setAttribute('max-block-size', '1200px')
      renderer.setAttribute('max-column-count', '2')
      renderer.setStyles?.(bookCss(s))
      for (const loc of shown.keys()) view.deleteAnnotation({ value: loc })
      shown = new Map()
      paint()
    },
    setMarks(m) { marks = m; paint() },
    clearSelection() { selecting = false; view.deselect() },
    async *search(q, signal, progress): AsyncGenerator<SearchHit> {
      for await (const r of view.search({ query: q, defaultLocale: 'tr', drawOptions: { color: '#7f9ccc', width: 2 } })) {
        if (signal.aborted) return
        if (r === 'done') return
        if (r.progress) progress(r.progress)
        for (const s of r.subitems ?? []) yield { loc: s.cfi, ...s.excerpt, label: plain(r.label) }
      }
    },
    async showHit(loc) {
      await view.goTo(loc)
      hit = { value: `foliate-search:${loc}` }
      await view.addAnnotation(hit)
    },
    clearSearch() { view.clearSearch(); if (hit) view.deleteAnnotation(hit); hit = null },
    async sentences(fromLoc) {
      const c = contents()
      if (!c) return { list: [], from: 0 }
      const list = sentencesFrom(c.doc.body, lang)
      let start: Range | null = null
      if (fromLoc) start = view.resolveCFI(fromLoc).anchor(c.doc)
      const at: Range | undefined = start ?? last?.range
      if (!at) return { list, from: 0 }
      const pos = (s: Sentence) => s.range.comparePoint(at.startContainer, at.startOffset)
      const inside = list.findIndex(s => pos(s) <= 0)
      if (inside < 0) return { list, from: list.length }
      // Sayfanın başı bir cümlenin ortasıysa önceki sayfaya dönmeden sonraki cümleden başlanır.
      const next = !fromLoc && !inView(list[inside].range) && list[inside + 1] && inView(list[inside + 1].range) ? inside + 1 : inside
      return { list, from: next }
    },
    async moreSentences() {
      for (;;) {
        const before = contents()?.index
        await renderer.nextSection()
        const c = contents()
        if (!c || c.index === before) return null
        const list = sentencesFrom(c.doc.body, lang)
        if (list.length) return list
      }
    },
    highlight(r) {
      const c = contents()
      c?.overlayer?.remove('ses')
      if (!r || !c?.overlayer || r.startContainer.ownerDocument !== c.doc) return
      c.overlayer.add('ses', r, spoken, { color: themes[settings.theme].spoken })
      if (inView(r)) renderer.keepAnchor?.(r)
      else renderer.scrollToAnchor(r)
    },
    destroy() { removeEventListener('pointerdown', edgeDown); removeEventListener('pointerup', edgeUp); try { view.close() } catch { /* açılırken kapatılmış olabilir */ } view.remove(); book.destroy?.() },
  }
  engine.apply(settings)
  return engine
}
