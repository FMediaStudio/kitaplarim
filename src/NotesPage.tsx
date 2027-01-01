import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as db from './db'
import { shareNotes } from './exportNotes'
import { Icon } from './icons'
import { homeLink } from './nav'
import { Notes } from './panels'
import * as sync from './sync'
import type { Book, Mark } from './types'
import { notify } from './ui'

const fold = (s: string) => s.toLocaleLowerCase('tr')
export interface Group { book: Book; marks: Mark[] }

/** Çizgiler ve not yazılmış yer imleri; en son not alınan kitap üstte, kitabın içinde okuma sırasıyla. */
export function groupNotes(books: Book[], marks: Mark[], query = ''): Group[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const last = (g: Group) => Math.max(...g.marks.map(m => m.createdAt))
  return books.filter(b => !b.deleted).map(book => ({
    book, marks: marks.filter(m => {
      if (m.bookId !== book.id || m.deleted || (m.kind === 'bookmark' && !m.note)) return false
      const all = fold(`${m.text} ${m.note} ${book.title} ${book.author}`)
      return words.every(w => all.includes(w))
    }).sort((a, b) => a.fraction - b.fraction || a.createdAt - b.createdAt),
  })).filter(g => g.marks.length).sort((a, b) => last(b) - last(a))
}

// Nottan kitaba gidip dönünce arama ve kaydırma yeri durur.
let kept = { query: '', top: 0 }
export const resetNotes = () => { kept = { query: '', top: 0 } }

export function NotesPage() {
  const [data, setData] = useState<[Book[], Mark[]] | null>(null)
  const [query, setQuery] = useState(kept.query)
  const draft = useRef<{ id: string; was: string; text: string } | null>(null)
  const edit = useCallback(async (id: string, patch: Parameters<typeof db.editMark>[1], was?: string) => {
    try { await db.editMark(id, patch, was) } catch (e) {
      console.warn(e)
      return notify('Kaydedilemedi. Cihazında yer kalmamış olabilir; biraz yer açıp yeniden dene.', undefined, undefined, 12000)
    }
    sync.syncSoon()
  }, [])
  const keep = useCallback(() => {
    const d = draft.current
    draft.current = null
    if (d && d.text.trim() !== d.was) edit(d.id, { note: d.text.trim() }, d.was).then(() => notify('Not kaydedildi'))
  }, [edit])

  useEffect(() => {
    let alive = true
    const load = async () => { const [b, m] = await Promise.all([db.allBooks(), db.allMarks()]); if (alive) setData([b, m]) }
    load()
    const off = db.onChange(load)
    // Sayfa kapanırken yarım kalan not da yazılır.
    const hide = () => { if (document.visibilityState === 'hidden') { const d = draft.current; if (d && d.text.trim() !== d.was) { const text = d.text.trim(); db.editMark(d.id, { note: text }, d.was).catch(() => {}); d.was = text } } }
    const scroll = () => { kept.top = scrollY }
    document.addEventListener('visibilitychange', hide)
    addEventListener('scroll', scroll, { passive: true })
    document.title = 'Notlarım'
    return () => { alive = false; off(); document.removeEventListener('visibilitychange', hide); removeEventListener('scroll', scroll); document.title = 'Kitaplarım' }
  }, [])
  const ready = !!data
  useEffect(() => { if (ready) scrollTo(0, kept.top) }, [ready])

  const all = useMemo(() => data ? groupNotes(...data) : [], [data])
  const shown = useMemo(() => data ? groupNotes(...data, query) : [], [data, query])
  const count = shown.reduce((n, g) => n + g.marks.length, 0)

  return <div className="sayfa notsayfasi"><header><a className="icon" href="#/" onClick={homeLink} aria-label="Kitaplarıma dön"><Icon name="back" /></a><h1>Notlarım</h1></header>
    {ready && !all.length && <p className="soluk">Henüz not yok. Kitapta bir cümleyi seçip altını çizince ya da not ekleyince burada görünür.</p>}
    {!!all.length && <div><input type="search" aria-label="Notlarda ara" placeholder="Notlarda ara" value={query} onChange={e => { setQuery(e.target.value); kept.query = e.target.value }} />
      <p className="soluk sayi" role="status">{count ? `${count} not` : `“${query.trim()}” notlarında geçmiyor.`}</p></div>}
    {shown.map(({ book, marks }) => <section key={book.id} aria-label={book.title}>
      <div className="kitapbasi"><h2>{book.title}{book.author && <span className="soluk">{book.author}</span>}</h2>
        <button type="button" className="icon" aria-label={`${book.title} notlarını dışa aktar`} onClick={async () => { keep(); shareNotes(book, await db.marksOf(book.id)) }}><Icon name="share" size={20} /></button></div>
      <Notes marks={marks} onGo={m => { keep(); location.hash = `/oku/${book.id}/${m.id}` }}
        onDraft={(m, text) => { if (draft.current?.id !== m.id) keep(); draft.current = { id: m.id, was: draft.current?.was ?? m.note, text } }} onKeep={keep}
        onDelete={m => { if (draft.current?.id === m.id) draft.current = null; edit(m.id, { deleted: true }).then(() => notify(m.kind === 'line' ? 'Çizgi silindi' : 'Yer imi kaldırıldı', 'Geri al', () => edit(m.id, { deleted: false }))) }} />
    </section>)}
  </div>
}
