import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as db from './db'
import { openEngine, type Engine, type Location, type Selected } from './engine/types'
import { shareNotes } from './exportNotes'
import { fileFor } from './importBook'
import { Icon, Solid } from './icons'
import { settle, union } from './merge'
import { MarkSheet, Notes, Search, StyleSheet, emptySearch, Toc, VoiceSheet } from './panels'
import { goHome, homeLink, useBackCloses } from './nav'
import * as sync from './sync'
import { adi, dogalMi, getDurum, uyandir, yokla } from './ses/dogal'
import { Speaker, voicesFor, type SpeakState } from './tts'
import type { Book, Mark, MarkColor, Position, RemotePosition, Settings } from './types'
import { ago, notify, Sheet } from './ui'

type Panel = null | 'icindekiler' | 'notlar' | 'ara' | 'yazi' | 'ses'
const useMedia = (q: string) => {
  const [on, set] = useState(() => matchMedia(q).matches)
  useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [q])
  return on
}
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

/** at: Notlarım'dan gelinen çizginin kimliği; kitap orada açılır ama kaldığın yer değişmez. */
export function Reader({ id, at, settings, update }: { id: string; at?: string; settings: Settings; update(p: Partial<Settings>): void }) {
  const wide = useMedia('(min-width: 1000px)'), roomy = useMedia('(min-width: 1240px)')
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<Engine | null>(null)
  const speaker = useRef<Speaker | null>(null)
  const [book, setBook] = useState<Book>()
  const [ready, setReady] = useState(false)
  const [message, setMessage] = useState('Kitap açılıyor…')
  const [failed, setFailed] = useState(false)
  const [here, setHere] = useState<Location | null>(null)
  const [marks, setMarks] = useState<Mark[]>([])
  const [panel, setPanel] = useState<Panel>(null)
  const [chrome, setChrome] = useState(true)
  const [sel, setSel] = useState<Selected | null>(null)
  const [active, setActive] = useState<Mark | null>(null)
  const [writing, setWriting] = useState(false)
  const [speak, setSpeak] = useState<SpeakState>('kapali')
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [lang, setLang] = useState('tr')
  const [timer, setTimer] = useState<number | 'bolum'>(0)
  const [ask, setAsk] = useState<RemotePosition | null>(null)

  const baseline = useRef({ fraction: -1, loc: '' }), latest = useRef<Location | null>(null), pending = useRef(0)
  /** Ekranda duran yer. Başka sekmeler kaydı değiştirebileceği için karar ve kayıt buna göre yapılır. */
  const shown = useRef<Position | undefined>(undefined)
  const free = useRef(0), draft = useRef<{ id: string; was: string; text: string } | null>(null)
  const drafting = (m: Mark, text: string) => {
    if (draft.current?.id !== m.id) keepDraft()
    draft.current = { id: m.id, was: draft.current?.was ?? m.note, text }
  }
  const from = useRef(at)
  const askBox = useRef<HTMLElement>(null)
  // Soru bir kez odaklanır; o sırada bir yere yazılıyorsa yazı bölünmez.
  useEffect(() => { if (ask && !document.activeElement?.matches('input,textarea')) askBox.current?.focus({ preventScroll: true }) }, [ask])
  const live = useRef({ settings, marks, panel, sel, active, covered: false })
  live.current = { settings, marks, panel, sel, active, covered: chrome && !wide }
  /** Kayıt yazılamazsa kullanıcı bilmeli; sessizce kaybolmasın. */
  const kept = useCallback(async <T,>(p: Promise<T>): Promise<T | null> => {
    try { return await p } catch (e) {
      console.warn(e)
      notify('Kaydedilemedi. Cihazında yer kalmamış olabilir; biraz yer açıp yeniden dene.', undefined, undefined, 12000)
      return null
    }
  }, [])
  /** Yarım kalan not, pencere nasıl kapanırsa kapansın saklanır. */
  const keepDraft = useCallback(() => {
    const d = draft.current
    draft.current = null
    if (!d || d.text.trim() === d.was) return
    kept(db.editMark(d.id, { note: d.text.trim() }, d.was)).then(() => notify('Not kaydedildi'))
    sync.syncSoon()
  }, [kept])

  const found = useRef(emptySearch()), boxes = useRef(false)
  const unbox = () => { if (boxes.current) { boxes.current = false; engine.current?.clearSearch() } }
  const closeAll = useCallback(() => {
    keepDraft()
    setPanel(null); setWriting(false); setActive(null); setSel(null)
    if (ask) { later.current = `${ask.by}:${ask.at}`; setAsk(null) }
    engine.current?.clearSelection()
  }, [keepDraft, ask])
  useBackCloses(!!(panel || active || sel || ask), closeAll)

  /* ---------- kaldığın yer ---------- */
  // Infinity: kitap daha açılmadı. Açılış ne kadar sürerse sürsün, ilk yer bildirimi okuma sayılmaz.
  // Yalnızca kullanıcı ilerlediğinde ya da kitap sesli okunurken yer kaydedilir. Açılış, geç yüklenen
  // yazı tipi, ayar ve pencere değişikliği de yer bildirir ama okuma sayılmaz.
  const moved = useCallback(() => { free.current = Math.max(free.current, performance.now() + 5000) }, [])
  /** Yavaş açılan bölümlerde de varılan yer kaydedilsin diye gidiş bitene kadar beklenir. */
  const going = useRef(0)
  const heading = useCallback(async (go: void | Promise<void>) => {
    if (!go) return
    const until = going.current = performance.now() + 60000
    try { await go } catch (e) { console.warn(e) } finally { if (going.current === until) { going.current = 0; moved() } }
  }, [moved])
  const save = useCallback(async () => {
    clearTimeout(pending.current)
    pending.current = 0
    if (!latest.current) return
    const p = await kept(db.savePlace(id, latest.current, shown.current?.seen))
    if (p) shown.current = p
    sync.syncSoon()
  }, [id, kept])
  const flush = useCallback(async () => { if (pending.current) await save() }, [save])

  /** Bağlantı, arama, içindekiler ya da kaydırıcıyla atlanırsa önceki yere dönülebilir. */
  /** Kararı ertelenen yer; diğer cihaz ilerlemedikçe bu açılışta yeniden sorulmaz. */
  const later = useRef('')
  const change = useRef(update)
  change.current = update
  const origin = useRef<{ from: Location; timer: number } | null>(null)
  /** Kullanıcı okumayı sürdürüyor: dönülecek yer artık geçerli değil. */
  const reading = useCallback(() => { moved(); clearTimeout(origin.current?.timer); origin.current = null }, [moved])
  const jumping = useCallback(() => {
    moved()
    const from = origin.current?.from ?? latest.current
    clearTimeout(origin.current?.timer)
    if (!from) return
    origin.current = { from, timer: window.setTimeout(() => {
      const to = latest.current
      if (engine.current && to && Math.abs(to.fraction - from.fraction) > .003)
        notify(`%${Math.round(to.fraction * 100)} noktasındasın`, 'Geri dön', () => { reading(); heading(engine.current?.goTo(from.loc)) })
    }, 900) }
  }, [moved, reading])

  /** Diğer cihazın yerine gider. chosen: kullanıcı seçti; buradaki yer de görülmüş sayılır ve bir daha sorulmaz. */
  const accept = useCallback(async (r: RemotePosition, chosen = false) => {
    clearTimeout(pending.current)
    pending.current = free.current = 0
    const p = await kept(chosen ? db.savePlace(id, r, union(shown.current?.seen, r.seen)) : db.takePlace(id, r))
    if (p) shown.current = p
    if (chosen) sync.syncSoon(500)
    await engine.current?.goTo(r.loc)
  }, [id, kept])

  const checkRemote = useCallback(async () => {
    if (!engine.current || (speaker.current && speaker.current.state !== 'kapali')) return
    await flush()
    const mine = shown.current, d = settle(mine, await sync.remotePositions(id), db.me)
    if (d.seen && mine) { shown.current = { ...mine, seen: d.seen }; await kept(db.putPosition(shown.current)) }
    if (!d.take) return setAsk(d.ask && `${d.ask.by}:${d.ask.at}` !== later.current ? d.ask : null)
    const r = d.take, back = latest.current?.loc
    setAsk(null)
    await accept(r)
    if (Math.abs((mine?.fraction ?? 0) - r.fraction) > .003) notify(`${r.device} cihazında kaldığın yere geçildi`, back ? 'Geri dön' : undefined, () => { moved(); heading(engine.current?.goTo(back!)) })
  }, [id, accept, flush, moved, kept])

  /* ---------- açılış ---------- */
  useEffect(() => {
    let alive = true, mineEngine: Engine | null = null
    sync.setOpenBook(id)
    free.current = going.current = 0
    shown.current = undefined
    later.current = ''
    let file: Blob | undefined
    ;(async () => {
      const b = await db.getBook(id)
      if (!alive) return
      if (!b || b.deleted) { setFailed(true); setMessage('Bu kitap artık kitaplığında yok.'); return }
      setBook(b)
      document.title = b.title
      if (navigator.onLine && await sync.loadConfig()) await Promise.race([sync.sync(), wait(2500)])
      let blob = await db.getFile(id)
      if (!blob) { if (alive) setMessage('Kitap indiriliyor…'); await sync.download(b); blob = await db.getFile(id) }
      if (!alive) return
      file = blob
      const e = await openEngine(host.current!, fileFor(b, blob!), {
        onLocation(l) {
          latest.current = l
          setHere(l)
          const aloud = speaker.current && speaker.current.state !== 'kapali' && speaker.current.state !== 'durdu'
          if (!aloud && performance.now() > Math.max(free.current, going.current)) { baseline.current = l; return }
          if (l.loc === baseline.current.loc && Math.abs(l.fraction - baseline.current.fraction) < 1e-6) return
          baseline.current = l
          if (aloud) { clearTimeout(origin.current?.timer); origin.current = null } // dinlemek de okumaktır
          else moved() // kaydırma sürerken süre uzar
          db.notePlace(id, l, shown.current?.seen)
          clearTimeout(pending.current)
          pending.current = window.setTimeout(save, 600)
        },
        onSelect(s) { setSel(s); if (s) { keepDraft(); setActive(null); setWriting(false); setPanel(null) } },
        onMark(loc) { const m = live.current.marks.find(m => m.loc === loc); if (m) { keepDraft(); setPanel(null); setWriting(false); setActive(m) } },
        onTap(zone) {
          if (live.current.active || live.current.panel) { keepDraft(); setWriting(false); setActive(null); setPanel(null); return }
          unbox()
          // Çubuklar açıkken altlarında okunmamış satır kalabilir: ilk dokunuş yalnızca onları kapatır.
          if (zone === 'orta' || live.current.covered) setChrome(c => !c)
          else { setChrome(false); reading(); heading(zone === 'sag' ? engine.current?.next() : engine.current?.prev()) }
        },
        onKey: k => key.current(k),
        onInput: reading,
        onZoom: zoom => change.current({ zoom }),
        onJump: jumping,
        onLink(url) {
          let host = url
          try { host = new URL(url).hostname } catch { return }
          notify(`Kitaptaki bağlantı: ${host}`, 'Aç', () => window.open(url, '_blank', 'noopener,noreferrer'))
        },
      }, live.current.settings, b.lang)
      if (!alive) { e.destroy(); return }
      mineEngine = engine.current = e
      const mine = await db.getPosition(id), m = await db.marksOf(id), d = settle(mine, await sync.remotePositions(id), db.me), r = d.take
      e.setMarks(m)
      setMarks(m)
      shown.current = r ? await db.takePlace(id, r) : mine
      const note = m.find(x => x.id === from.current), place = r ?? mine
      // Yenilenince ya da geri gelince kitap yine kaldığın yerden açılsın.
      if (from.current) history.replaceState(history.state, '', `#/oku/${id}`)
      from.current = undefined
      await e.start((note ?? place)?.loc ?? null)
      if (note) await e.goTo(note.loc)
      if (!alive) return
      setReady(true)
      if (e.kind === 'pdf' && document.activeElement === document.body) (host.current?.querySelector('.pdf') as HTMLElement | null)?.focus({ preventScroll: true })
      if (note) {
        if (place && Math.abs(place.fraction - note.fraction) > .003) notify(`Kaldığın yer %${Math.round(place.fraction * 100)}`, 'Oraya dön', () => engine.current?.goTo(place.loc), 12000)
      } else if (d.ask) setAsk(d.ask)
      else if (r && mine && Math.abs(mine.fraction - r.fraction) > .003) notify(`${r.device} cihazında kaldığın yerden açıldı`)
    })().catch(e => {
      if (!alive) return
      console.warn(e)
      setFailed(true)
      setMessage(e instanceof sync.SyncError ? e.message : 'Kitap açılamadı. Dosya bozuk olabilir; silip yeniden eklemeyi dene.')
    })
    const offDb = db.onChange(async () => {
      const m = await db.marksOf(id), b = await db.getBook(id)
      if (!alive) return
      if (b?.deleted) {
        const d = draft.current
        if (d && file && d.text.trim() !== d.was) {
          d.was = d.text.trim()
          await kept(db.rescue(id, file, d.id, d.was))
          notify('Bu kitap diğer cihazında silinmişti. Yazdığın not kaybolmasın diye geri getirildi.', undefined, undefined, 12000)
          sync.syncSoon()
          return
        }
        notify('Bu kitap diğer cihazında silindi', undefined, undefined, 7000)
        goHome()
        return
      }
      setMarks(m); engine.current?.setMarks(m)
    })
    // Kaydırma çubuğu, tekerlek ve parmakla kaydırma da kullanıcının kendi hareketidir.
    const area = host.current!, inputs = ['wheel', 'touchmove'] as const
    // Kaydırma çubuğu basılı tutulup beklenebilir; bırakıldığını tarayıcı bildirmez.
    const press = () => { reading(); free.current = performance.now() + 60000 }
    area.addEventListener('pointerdown', press, { passive: true })
    inputs.forEach(n => area.addEventListener(n, reading, { passive: true }))
    const offSync = sync.subscribe(() => { if (engine.current === mineEngine && mineEngine) checkRemote() })
    const hide = () => { if (document.visibilityState === 'hidden') { flush(); const d = draft.current; if (d && d.text.trim() !== d.was) { const text = d.text.trim(); db.editMark(d.id, { note: text }, d.was).catch(() => {}); d.was = text } } }
    document.addEventListener('visibilitychange', hide)
    addEventListener('pagehide', flush)
    return () => {
      alive = false
      flush()
      keepDraft()
      area.removeEventListener('pointerdown', press)
      inputs.forEach(n => area.removeEventListener(n, reading))
      sync.setOpenBook(null)
      offDb(); offSync()
      document.removeEventListener('visibilitychange', hide)
      removeEventListener('pagehide', flush)
      speaker.current?.destroy()
      speaker.current = null
      mineEngine?.destroy()
      engine.current = null
      document.title = 'Kitaplarım'
      sync.syncSoon(300)
    }
  }, [id, save, flush, checkRemote, keepDraft, moved, jumping, reading])

  useEffect(() => { free.current = 0; engine.current?.apply(settings) }, [settings.theme, settings.font, settings.size, settings.line, settings.flow, settings.zoom, settings.pdfView])
  useEffect(() => {
    let w = host.current!.clientWidth
    const ro = new ResizeObserver(([e]) => { if (Math.abs(e.contentRect.width - w) > 1) { w = e.contentRect.width; free.current = 0 } })
    ro.observe(host.current!)
    return () => ro.disconnect()
  }, [])

  /* ---------- işaretler ---------- */
  const editMark = async (m: Mark, patch: Parameters<typeof db.editMark>[1], was?: string) => { await kept(db.editMark(m.id, patch, was)); sync.syncSoon() }
  const makeMark = async (color: MarkColor): Promise<Mark | null> => {
    if (!sel) return null
    const old = marks.find(m => m.kind === 'line' && m.loc === sel.loc)
    if (old) await editMark(old, { color })
    const m = old ? { ...old, color } : await kept(db.addMark({ bookId: id, kind: 'line', color, note: '', ...sel }))
    if (!m) return null
    sync.syncSoon()
    engine.current?.clearSelection()
    setSel(null)
    return m
  }
  const dropMark = async (m: Mark) => {
    setActive(null)
    await editMark(m, { deleted: true })
    notify(m.kind === 'line' ? 'Çizgi silindi' : 'Yer imi kaldırıldı', 'Geri al', () => editMark(m, { deleted: false }))
  }
  const bookmark = useMemo(() => marks.find(m => m.kind === 'bookmark' && here && (m.loc === here.loc || engine.current?.shows(m.loc))), [marks, here])
  const toggleBookmark = async () => {
    if (bookmark) return dropMark(bookmark)
    if (!here) return
    if (await kept(db.addMark({ bookId: id, kind: 'bookmark', loc: here.loc, text: '', note: '', color: 'altin', label: here.label, fraction: here.fraction }))) notify('Yer imi eklendi')
    sync.syncSoon()
  }
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); notify('Kopyalandı') } catch { notify('Kopyalanamadı. Metni seçip cihazının kopyala seçeneğini kullan.') }
    engine.current?.clearSelection()
    setSel(null)
  }

  /* ---------- sesli okuma ---------- */
  /** Seçili ses doğalsa, inmişse ve kitap Türkçeyse adı; değilse cihazın sesi okur. */
  const natural = (lang: string) => { const v = live.current.settings.voice; return lang === 'tr' && dogalMi(v) && getDurum().hazir[adi(v)] ? adi(v) : null }
  const listen = async (from?: string) => {
    const e = engine.current
    if (!e) return
    // iPhone sesi yalnızca dokunma anında açılıyor
    if ('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(''))
    uyandir()
    setPanel(null); setSel(null); setActive(null); setChrome(false)
    e.clearSelection()
    const { list, from: at } = await e.sentences(from)
    const [v] = await Promise.all([voicesFor(e.lang), yokla().catch(() => {})])
    setVoices(v)
    setLang(e.lang)
    const dogal = natural(e.lang)
    if (!dogal && !v.length && e.lang === 'tr' && (!('speechSynthesis' in window) || speechSynthesis.getVoices().length)) {
      setPanel('ses')
      return notify('Bu cihazda Türkçe konuşma sesi yok. Açılan listeden doğal bir ses indirebilirsin.', undefined, undefined, 12000)
    }
    if (!('speechSynthesis' in window) && !dogal) return notify('Bu tarayıcı sesli okumayı desteklemiyor. Chrome, Edge veya Safari kullan.')
    if (!dogal && !v.length && speechSynthesis.getVoices().length)
      return notify(`Bu cihazda ${e.lang === 'tr' ? 'Türkçe' : 'kitabın dilinde'} konuşma sesi yok. Cihazının dil veya "metin okuma" ayarlarından sesi yükle.`, undefined, undefined, 12000)
    if (!list.length && e.kind === 'pdf' && !(await e.moreSentences()))
      return notify('Bu PDF’te seçilebilir metin yok, bu yüzden sesli okunamıyor.')
    const s = speaker.current ??= new Speaker({
      onState: st => { setSpeak(st); if (st === 'kapali') { moved(); engine.current?.highlight(null); setTimer(0) } },
      onSentence: x => engine.current?.highlight(x.range),
      more: () => engine.current?.moreSentences() ?? Promise.resolve(null),
      onError: m => notify(m, undefined, undefined, 12000),
    })
    s.lang = e.lang
    s.dogal = dogal
    s.voice = v.find(x => x.voiceURI === live.current.settings.voice) ?? v[0] ?? null
    s.rate = live.current.settings.rate
    s.play(list, at)
  }
  useEffect(() => {
    const s = speaker.current
    if (!s) return
    s.rate = settings.rate
    s.dogal = natural(s.lang)
    s.voice = voices.find(v => v.voiceURI === settings.voice) ?? voices[0] ?? null
    s.restart()
  }, [settings.rate, settings.voice])
  useEffect(() => {
    if (speaker.current) speaker.current.stopAtChapterEnd = timer === 'bolum'
    if (typeof timer !== 'number' || !timer) return
    const t = setTimeout(() => { speaker.current?.pause(); setTimer(0); notify('Süre doldu, okuma duraklatıldı') }, timer * 60000)
    return () => clearTimeout(t)
  }, [timer])

  /* ---------- klavye ---------- */
  const key = useRef((_: KeyboardEvent) => {})
  key.current = e => {
    moved()
    const t = e.target as HTMLElement
    if (e.key === 'Escape' && t?.closest?.('.isaret,.uzak')) { e.preventDefault(); return closeAll() }
    if (e.ctrlKey || e.metaKey || e.altKey || t?.closest?.('input,textarea,select,[role=dialog]')) return
    const s = speaker.current
    if (e.key === ' ' && t?.closest?.('button,a')) return
    const turn = (n: 1 | -1) => { unbox(); if (live.current.covered) return setChrome(false); reading(); heading(n > 0 ? engine.current?.next() : engine.current?.prev()) }
    const scrolls = engine.current?.kind === 'pdf' || settings.flow === 'kaydir'
    if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1)
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1)
    else if (scrolls && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { reading(); engine.current?.nudge(e.key === 'ArrowDown' ? 1 : -1) }
    else if (e.key === 'Home' || e.key === 'End') { jumping(); heading(engine.current?.goToFraction(e.key === 'Home' ? 0 : 1)) }
    else if (e.key === ' ') { if (s && s.state !== 'kapali') s.state === 'durdu' ? s.resume() : s.pause(); else turn(e.shiftKey ? -1 : 1) }
    else if (e.key === 'Enter' && !wide && !t?.closest?.('button,a')) setChrome(c => !c)
    else if (e.key === 'Escape') { if (panel || active || sel || ask) closeAll(); else if (!wide) setChrome(c => !c) }
    else return
    e.preventDefault()
  }
  useEffect(() => { const f = (e: KeyboardEvent) => key.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  const goTo = (loc: string) => { jumping(); heading(engine.current?.goTo(loc)) }
  const go = (loc: string) => { setPanel(null); goTo(loc) }
  const toc = ready ? engine.current?.toc ?? [] : []
  const currentToc = useMemo(() => toc.find(t => t.label === here?.label)?.href, [toc, here?.label])
  const notesBeside = roomy && settings.notesOpen
  const openNotes = () => roomy ? update({ notesOpen: !settings.notesOpen }) : setPanel(panel === 'notlar' ? null : 'notlar')
  const toggle = (p: Panel) => setPanel(panel === p ? null : p)
  const speaking = speak !== 'kapali'
  const notes = <Notes marks={marks} onGo={m => go(m.loc)} onDraft={drafting} onKeep={keepDraft} onDelete={dropMark} onExport={() => book && shareNotes(book, marks)} />
  const percent = `%${Math.round((here?.fraction ?? 0) * 100)}`
  const tools = <>
    {!wide && <button type="button" disabled={!ready} onClick={() => toggle('icindekiler')}><Icon name="toc" />İçindekiler</button>}
    <button type="button" disabled={!ready} onClick={() => toggle('ara')}><Icon name="search" />Ara</button>
    <button type="button" disabled={!ready} onClick={() => speaking ? speaker.current?.stop() : listen()}><Icon name="listen" />{speaking ? 'Sesi kes' : 'Dinle'}</button>
    <button type="button" aria-pressed={roomy ? settings.notesOpen : undefined} onClick={openNotes}><Icon name="note" />Notlar</button>
    <button type="button" onClick={() => toggle('yazi')}><span className="aa" aria-hidden="true">Aa</span>Yazı</button>
  </>
  const mark = <button type="button" className="icon" aria-label={bookmark ? 'Yer imini kaldır' : 'Yer imi ekle'} aria-pressed={!!bookmark} disabled={!ready} onClick={toggleBookmark}><Icon name="bookmark" fill={!!bookmark} /></button>
  const slider = <div className="konum"><input type="range" min={0} max={1000} aria-label="Kitaptaki yer" value={Math.round((here?.fraction ?? 0) * 1000)} disabled={!ready} aria-valuetext={here?.page ?? percent} onChange={e => { jumping(); heading(engine.current?.goToFraction(+e.target.value / 1000)) }} /><span>{here?.page ?? percent}</span></div>

  return <div className={`okuma ${chrome && !wide ? 'acik' : ''} ${notesBeside ? 'notlu' : ''}`}>
    {wide && <nav className="yan" aria-label="İçindekiler">
      <div className="yanbas"><a className="geri" href="#/" onClick={homeLink}><Icon name="back" size={20} />Kitaplarım</a>{mark}</div>
      <h1>{book?.title}</h1>
      <Toc items={toc} current={currentToc} onGo={go} />
      {slider}
      <div className="araclar">{tools}</div>
    </nav>}
    <div className="orta">
      {!wide && <header className="ust" inert={!chrome}><a className="icon" href="#/" onClick={homeLink} aria-label="Kitaplarıma dön"><Icon name="back" /></a><h1>{book?.title}</h1>{mark}</header>}
      <div className="metin" ref={host} data-testid="metin" />
      {!ready && <div className="bekle" role="status"><p>{message}</p>{failed && <a className="dolu" href="#/" onClick={homeLink}>Kitaplarıma dön</a>}</div>}
      <div className="ilerleme" aria-hidden="true"><i style={{ width: `${(here?.fraction ?? 0) * 100}%` }} /></div>
      {!wide && <footer className="alt" inert={!chrome}>{slider}<div className="araclar">{tools}</div></footer>}
      {speaking && <div className="sescubugu" role="group" aria-label="Sesli okuma">
        <button type="button" className="oynat" onClick={() => speak === 'durdu' ? speaker.current?.resume() : speaker.current?.pause()}><Solid name={speak === 'durdu' ? 'play' : 'pause'} />{speak === 'durdu' ? 'Devam et' : speak === 'hazirlaniyor' ? 'Hazırlanıyor' : 'Duraklat'}</button>
        <button type="button" className="icon" aria-label="Önceki cümle" onClick={() => speaker.current?.step(-1)}><Solid name="prev" /></button>
        <button type="button" className="icon" aria-label="Sonraki cümle" onClick={() => speaker.current?.step(1)}><Solid name="next" /></button>
        <button type="button" onClick={() => toggle('ses')}>Ses {settings.rate.toLocaleString('tr-TR')}×</button>
        <button type="button" className="icon" aria-label="Dinlemeyi kapat" onClick={() => speaker.current?.stop()}><Icon name="close" /></button>
      </div>}
      {ask && !writing ? <section className="sheet uzak" role="dialog" tabIndex={-1} ref={askBox} aria-label="Diğer cihazdaki yer"><h2>{ask.device} cihazında {ask.fraction > (here?.fraction ?? 0) ? 'daha ileridesin' : 'başka bir yerdesin'}</h2>
        <p>{ago(ask.at).replace(/^./, c => c.toLocaleUpperCase('tr'))} %{Math.round(ask.fraction * 100)} noktasında{ask.label && ` (${ask.label})`} kaldın. Burada {percent} açık.</p>
        <div className="ikili"><button type="button" className="cerceve" onClick={async () => { const r = ask, p = latest.current; setAsk(null); if (p) { const s = await kept(db.savePlace(id, p, union(shown.current?.seen, r.seen))); if (s) shown.current = s } sync.syncSoon(500) }}>Burada kal</button>
          <button type="button" className="dolu" onClick={() => { const r = ask; setAsk(null); accept(r, true) }}>%{Math.round(ask.fraction * 100)} noktasına git</button></div></section>
      : (sel || active) ? <MarkSheet key={active?.id ?? 'secim'} mark={active} writing={writing}
          onColor={async c => { if (active) { setActive({ ...active, color: c }); await editMark(active, { color: c }) } else await makeMark(c) }}
          onNote={async () => { const m = active ?? await makeMark('altin'); if (m) { setActive(m); setWriting(true) } }}
          onDraft={text => active && drafting(active, text)}
          onSaveNote={() => { keepDraft(); setActive(null); setWriting(false) }}
          onListen={() => listen((active ?? sel)!.loc)} onCopy={() => copy((active ?? sel)!.text)} onDelete={() => active && dropMark(active)}
          onClose={() => { keepDraft(); setActive(null); setWriting(false); setSel(null); engine.current?.clearSelection() }} />
      : panel === 'icindekiler' && !wide ? <Sheet title="İçindekiler" className="uzun" onClose={() => setPanel(null)}><Toc items={toc} current={currentToc} onGo={go} /></Sheet>
      : panel === 'notlar' && !roomy ? <Sheet title="Notlar" className="uzun" onClose={() => setPanel(null)}>{notes}</Sheet>
      : panel === 'ara' && engine.current ? <Search engine={engine.current} memo={found} onGo={loc => { boxes.current = true; if (!wide) setPanel(null); jumping(); heading(engine.current?.showHit(loc)) }} onClose={() => { boxes.current = true; unbox(); setPanel(null) }} />
      : panel === 'yazi' ? <StyleSheet pdf={engine.current?.kind === 'pdf'} settings={settings} update={update} onClose={() => setPanel(null)} />
      : panel === 'ses' ? <VoiceSheet settings={settings} update={update} voices={voices} turkce={lang === 'tr'} timer={timer} setTimer={setTimer} onClose={() => setPanel(null)} />
      : null}
    </div>
    {notesBeside && <aside className="notpaneli" aria-label="Notlar"><h2>Notlar</h2>{notes}</aside>}
  </div>
}
