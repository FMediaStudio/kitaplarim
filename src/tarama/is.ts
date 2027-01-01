import * as db from '../db'
import { importFile } from '../importBook'
import * as sync from '../sync'
import type { Book } from '../types'
import { notify } from '../ui'
import { shrink, type Scan } from './kucult'

/** Küçültme arkada sürer: bu sırada başka kitap okunabilir. Aynı anda tek kitap. */
export interface Work { name: string; done: number; total: number; started: number; stop(): void }
let work: Work | null = null
const subs = new Set<() => void>()
const set = (w: Work | null) => { work = w; subs.forEach(f => f()) }
export const getWork = () => work
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

const guard = (e: BeforeUnloadEvent) => e.preventDefault()
const mb = (n: number) => `${Math.max(1, Math.round(n / 1048576)).toLocaleString('tr-TR')} MB`

/** from: raftaki kitap küçültülüyorsa kaldığın yer ve yer imleri yeni kopyaya geçer. */
export async function start(file: File, scan: Scan, name: string, ocr: boolean, from?: Book) {
  if (work) return
  const stop = new AbortController()
  set({ name, done: 0, total: scan.pages, started: Date.now(), stop: () => stop.abort() })
  addEventListener('beforeunload', guard)
  const lock = await navigator.wakeLock?.request('screen').catch(() => null)
  try {
    const blob = await shrink(file, scan, { name: from ? `${from.title} (küçük)` : name, ocr, signal: stop.signal, progress: done => { if (work) set({ ...work, done }) }, renamed: !!from })
    const book = await importFile(new File([blob], `${name}.pdf`))
    if (from) {
      const at = await db.getPosition(from.id)
      if (at && !await db.getPosition(book.id)) await db.savePlace(book.id, at)
      for (const { kind, loc, text, note, color, label, fraction, deleted } of await db.marksOf(from.id))
        if (kind === 'bookmark' && !deleted) await db.addMark({ bookId: book.id, kind, loc, text, note, color, label, fraction })
    }
    notify(`“${book.title}” hazır: ${mb(file.size)} yerine ${mb(blob.size)}.${from ? ' Denedikten sonra eski büyük kitabı silebilirsin.' : ''}`, undefined, undefined, 15000)
    sync.sync()
  } catch (e) {
    if (stop.signal.aborted) notify(from ? 'Küçültme durduruldu.' : 'Küçültme durduruldu. Kitap eklenmedi.')
    else { console.warn(e); notify(`“${name}” küçültülemedi. ${from ? 'Raftaki kitap olduğu gibi duruyor.' : 'Yeniden ekleyip “Olduğu gibi ekle” seçebilirsin.'}`, undefined, undefined, 15000) }
  } finally {
    removeEventListener('beforeunload', guard)
    lock?.release().catch(() => {})
    set(null)
  }
}
