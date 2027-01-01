import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import * as db from './db'
import { ACCEPT, ensureCover, fileFor, fromName, ImportError, importFile } from './importBook'
import { Icon } from './icons'
import { useBackCloses } from './nav'
import { groupNotes, resetNotes } from './NotesPage'
import { ShrinkLine, ShrinkSheet, type Ask, type Choice } from './Shrink'
import * as sync from './sync'
import { getWork, start } from './tarama/is'
import { ASK_FROM, canShrink, inspect, type Scan } from './tarama/kucult'
import type { Book, Position, Settings } from './types'
import { ago, notify, Sheet } from './ui'

const fold = (s: string) => s.toLocaleLowerCase('tr')
const status = (p?: Position) => !p || p.fraction < .001 ? 'Yeni' : p.fraction > .985 ? 'Bitti' : `%${Math.max(1, Math.round(p.fraction * 100))}`

const fileSize = (n: number) => n < 1e5 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`

function Cover({ book }: { book: Book }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let url = '', alive = true
    const load = async () => {
      await ensureCover(book).catch(() => {})
      const c = await db.getCover(book.id)
      if (c?.size && alive) { url = URL.createObjectURL(c); setSrc(url) }
    }
    load()
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [book.id])
  return <span className="kapak">{src ? <img src={src} alt="" /> : <span>{book.title}</span>}</span>
}

export function SyncLine() {
  const s = useSyncExternalStore(sync.subscribe, sync.getState)
  const text = s.kind === 'kapali' ? 'Diğer cihazınla eşitle' : s.kind === 'calisiyor' ? 'Eşitleniyor…' : s.kind === 'cevrimdisi' ? 'Çevrimdışı, bağlanınca eşitlenecek'
    : s.kind === 'tamam' ? `Eşitlendi, ${ago(s.at)}` : 'Eşitlenemedi, ayrıntıyı gör'
  return <a className={`esit ${s.kind}`} href="#/esitleme"><Icon name="sync" size={18} />{text}</a>
}

export function Library({ settings, update }: { settings: Settings; update(p: Partial<Settings>): void }) {
  const [books, setBooks] = useState<Book[] | null>(null)
  const [pos, setPos] = useState(new Map<string, Position>())
  const [notes, setNotes] = useState(0)
  const [local, setLocal] = useState(new Set<string>())
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [busy, setBusy] = useState('')
  const [menu, setMenu] = useState<Book | null>(null)
  const [drag, setDrag] = useState(false)
  const linked = useSyncExternalStore(sync.subscribe, sync.getState).kind !== 'kapali'
  const input = useRef<HTMLInputElement>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  useBackCloses(!!menu, () => setMenu(null))
  useBackCloses(!!ask, () => ask?.answer(null, false))
  const question = useCallback((name: string, size: number, scan: Scan, onShelf: boolean) =>
    new Promise<[Choice, boolean]>(ok => setAsk({ name, size, scan, onShelf, answer: (c, ocr) => { setAsk(null); ok([c, ocr]) } })), [])

  const refresh = useCallback(async () => {
    const [b, p, f, m] = await Promise.all([db.allBooks(), db.allPositions(), db.fileIds(), db.allMarks()])
    setNotes(groupNotes(b, m).reduce((n, g) => n + g.marks.length, 0))
    setBooks(b.filter(x => !x.deleted)); setPos(new Map(p.map(x => [x.bookId, x]))); setLocal(new Set(f))
  }, [])
  useEffect(() => {
    let t = 0
    refresh()
    const off = db.onChange(() => { clearTimeout(t); t = window.setTimeout(refresh, 60) })
    return () => { off(); clearTimeout(t) }
  }, [refresh])

  const add = useCallback(async (files: File[]) => {
    const errors: string[] = []
    let n = 0
    for (const [i, f] of files.entries()) {
      const pdf = /\.pdf$/i.test(f.name) && f.size >= ASK_FROM && canShrink() && !getWork()
      if (pdf) {
        setBusy(`İnceleniyor: ${f.name}`)
        const scan = await inspect(f).catch(e => { console.warn(e); return null })
        setBusy('')
        const [choice, ocr] = scan ? await question(fromName(f.name), f.size, scan, false) : ['oldugu' as const, false]
        if (choice === 'kucult') start(f, scan!, fromName(f.name), ocr)
        if (choice !== 'oldugu') continue
      }
      setBusy(files.length > 1 ? `${i + 1} / ${files.length} ekleniyor: ${f.name}` : `Ekleniyor: ${f.name}`)
      try { await importFile(f); n++ } catch (e) { errors.push(e instanceof ImportError ? e.message : `"${f.name}" eklenemedi. Cihazında boş yer olduğundan emin ol.`) }
    }
    setBusy('')
    if (errors.length) notify(errors.join(' '), undefined, undefined, 15000)
    else if (n) notify(n > 1 ? `${n} kitap eklendi` : 'Kitap eklendi')
    if (n) sync.sync()
  }, [question])

  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setDrag(true) } }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setDrag(false) }
    const drop = (e: DragEvent) => { e.preventDefault(); setDrag(false); add([...e.dataTransfer?.files ?? []]) }
    addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop)
    return () => { removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop) }
  }, [add])

  const shown = useMemo(() => {
    const when = (b: Book) => Math.max(pos.get(b.id)?.at ?? 0, b.addedAt)
    const q = fold(query.trim())
    return (books ?? []).filter(b => !q || fold(`${b.title} ${b.author}`).includes(q)).sort((a, b) => when(b) - when(a))
  }, [books, pos, query])

  const shrinkBook = async (b: Book) => {
    setMenu(null)
    const blob = await db.getFile(b.id)
    if (!blob) return
    setBusy(`İnceleniyor: ${b.title}`)
    const scan = await inspect(blob).catch(e => { console.warn(e); return null })
    setBusy('')
    if (!scan) return notify('Bu PDF’in yazısı zaten var ya da sayfaları resim değil. Küçültmeye gerek yok.', undefined, undefined, 8000)
    const [choice, ocr] = await question(b.title, b.size, scan, true)
    if (choice === 'kucult') start(fileFor(b, blob), scan, b.title, ocr, b)
  }

  const remove = async (b: Book) => { setMenu(null); await db.deleteBook(b.id); notify(`"${b.title}" silindi`); sync.sync() }

  return <div className={`kitaplik ${drag ? 'surukle' : ''}`}>
    <header className="kbas" inert={!!menu || !!ask}><h1>Kitaplarım</h1>
      <div className="secim" role="group" aria-label="Görünüm">
        <button type="button" className="icon" aria-label="Liste görünümü" aria-pressed={settings.view === 'liste'} onClick={() => update({ view: 'liste' })}><Icon name="list" /></button>
        <button type="button" className="icon" aria-label="Kapak görünümü" aria-pressed={settings.view === 'kapak'} onClick={() => update({ view: 'kapak' })}><Icon name="grid" /></button>
      </div></header>
    {searching && <input className="arama" type="search" autoFocus aria-label="Kitap veya yazar ara" placeholder="Kitap veya yazar ara" value={query} onChange={e => setQuery(e.target.value)} />}
    <main inert={!!menu || !!ask}>
      {books && !books.length && <div className="bos"><h2>Henüz kitabın yok</h2><p>EPUB, PDF, MOBI, AZW3, FB2 veya TXT dosyası ekle. Bilgisayarda dosyayı bu pencereye sürükleyebilirsin.</p></div>}
      {!!books?.length && !shown.length && <div className="bos"><h2>“{query}” bulunamadı</h2><p>Başka bir ad veya yazar dene.</p></div>}
      {!!books?.length && !searching && <a className="notlarim" href="#/notlar" onClick={resetNotes}><Icon name="note" size={20} />Notlarım{!!notes && <span className="soluk">{notes}</span>}</a>}
      <ul className={settings.view}>{shown.map((b, i) => {
        const p = pos.get(b.id)
        return <li key={b.id} className={i === 0 && p && !query ? 'son' : ''}>
          <a href={`#/oku/${b.id}`}>
            {settings.view === 'kapak' && <Cover book={b} />}
            <span className="ad">{b.title}</span><span className="durum">{status(p)}</span>
            <span className="yazar">{[b.author, b.size > sync.MAX_FILE ? linked && '100 MB’tan büyük, eşitlenmiyor' : !local.has(b.id) && 'Açınca indirilecek'].filter(Boolean).join(', ') || b.format.toUpperCase()}</span>
            <span className="cizgi" aria-hidden="true"><i style={{ width: `${(p?.fraction ?? 0) * 100}%` }} /></span>
          </a>
          <button type="button" className="icon" aria-label={`${b.title} seçenekleri`} onClick={() => setMenu(b)}><Icon name="more" size={22} /></button>
        </li>
      })}</ul>
    </main>
    <footer inert={!!menu || !!ask}>
      <ShrinkLine />
      {busy ? <p className="esit" role="status">{busy}</p> : <SyncLine />}
      <div className="ikili">
        <button type="button" className="cerceve" onClick={() => { setSearching(!searching); setQuery('') }}>{searching ? 'Aramayı kapat' : 'Ara'}</button>
        <button type="button" className="dolu" disabled={!!busy} onClick={() => input.current?.click()}>Kitap ekle</button>
      </div>
      <input ref={input} type="file" multiple accept={ACCEPT} hidden data-testid="dosya" onChange={e => { add([...e.target.files ?? []]); e.target.value = '' }} />
    </footer>
    {menu && <><div className="perde" onClick={() => setMenu(null)} /><Sheet modal title={menu.title} onClose={() => setMenu(null)}>
      <p className="soluk">{[menu.author, menu.format.toUpperCase(), fileSize(menu.size)].filter(Boolean).join(', ')}</p>
      {menu.format === 'pdf' && local.has(menu.id) && canShrink() && !getWork() && <button type="button" className="cerceve" onClick={() => shrinkBook(menu)}>Küçült ve yazıya çevir</button>}
      <p>Silersen kitap, notları ve kaldığın yer eşitlenen tüm cihazlardan kalkar.</p>
      <div className="ikili"><button type="button" className="cerceve" onClick={() => setMenu(null)}>Vazgeç</button><button type="button" className="sil" onClick={() => remove(menu)}>Kitabı sil</button></div>
    </Sheet></>}
    {ask && <><div className="perde" onClick={() => ask.answer(null, false)} /><ShrinkSheet ask={ask} /></>}
  </div>
}
