import { openDB, type DBSchema } from 'idb'
import { joinNotes, mergeBook, mergeMark, parseSeen, withSeen } from './merge'
import { defaultSettings, type Book, type Mark, type Position, type RemotePosition, type Seen, type Settings } from './types'

interface Schema extends DBSchema {
  books: { key: string; value: Book }
  files: { key: string; value: Blob }
  covers: { key: string; value: Blob }
  positions: { key: string; value: Position }
  marks: { key: string; value: Mark; indexes: { bookId: string } }
  kv: { key: string; value: unknown }
}

// async: tarayıcı saklamayı engellerse hata burada fırlamaz, opened reddedilir.
const db = (async () => openDB<Schema>('kitaplarim', 1, {
  upgrade(d) {
    d.createObjectStore('books', { keyPath: 'id' })
    d.createObjectStore('files')
    d.createObjectStore('covers')
    d.createObjectStore('positions', { keyPath: 'bookId' })
    d.createObjectStore('marks', { keyPath: 'id' }).createIndex('bookId', 'bookId')
    d.createObjectStore('kv')
  },
}))()
/** Tarayıcı veri saklamaya izin vermiyorsa reddedilir. */
export const opened = db.then(() => {})

/* ---------- küçük, anında yazılan kayıtlar ---------- */
const store = {
  get(k: string) { try { return localStorage.getItem(k) } catch { return null } },
  set(k: string, v: string) { try { localStorage.setItem(k, v) } catch { /* yer yoksa veritabanı kaydı yeterli */ } },
  del(k: string) { try { localStorage.removeItem(k) } catch { /* yoksa sorun değil */ } },
}
/** Bu cihazın değişmeyen kısa kimliği. */
export const me = store.get('cihaz') ?? crypto.randomUUID().slice(0, 8)
store.set('cihaz', me)

let last = 0
/** Hep artan sayı: cihaz saati geri alınsa bile yeni değişiklik eskisinden büyük kalır. */
function stamp() {
  last = Math.max(Date.now(), last + 1, +(store.get('sayac') ?? 0) + 1)
  store.set('sayac', String(last))
  return last
}
const bump = (seen: Seen | undefined, at: number): Seen => ({ ...seen, [me]: Math.max(at, (seen?.[me] ?? 0) + 1) })

/* ---------- değişiklik haberi (diğer sekmeler dahil) ---------- */
const listeners = new Set<() => void>()
export const onChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('kitaplarim')
const tell = () => listeners.forEach(f => f())
if (channel) channel.onmessage = tell
const changed = () => { tell(); channel?.postMessage(0) }

/* ---------- kitaplar ---------- */
export const allBooks = async () => (await (await db).getAll('books')).map(withSeen)
export const getBook = async (id: string) => (await db).get('books', id)
export const getFile = async (id: string) => (await db).get('files', id)
export const putFile = async (id: string, f: Blob) => { await (await db).put('files', f, id); changed() }
export const fileIds = async () => (await db).getAllKeys('files')
export const getCover = async (id: string) => (await db).get('covers', id)
export const putCover = async (id: string, f: Blob) => { await (await db).put('covers', f, id); changed() }

/** Kitap ve dosyası birlikte yazılır; yer yetmezse ikisi de yazılmaz. */
export async function addBook(b: Omit<Book, 'updatedAt' | 'seen'>, file: Blob, cover: Blob | null) {
  const tx = (await db).transaction(['books', 'files', 'covers'], 'readwrite')
  const old = await tx.objectStore('books').get(b.id), at = stamp()
  tx.objectStore('files').put(file, b.id)
  tx.objectStore('covers').put(cover ?? new Blob(), b.id)
  tx.objectStore('books').put({ ...b, updatedAt: at, seen: bump(old && withSeen(old).seen, at) })
  await tx.done
  changed()
}

/** Silinen kitabın kaydı "silindi" olarak kalır ki diğer cihazlar da öğrensin. */
export async function deleteBook(id: string) {
  const tx = (await db).transaction(['books', 'files', 'covers', 'positions', 'marks'], 'readwrite'), at = stamp()
  const b = await tx.objectStore('books').get(id)
  if (b) {
    for (const m of await tx.objectStore('marks').index('bookId').getAll(id))
      if (!m.deleted) tx.objectStore('marks').put({ ...m, deleted: true, updatedAt: at, seen: bump(withSeen(m).seen, at) })
    tx.objectStore('books').put({ ...b, deleted: true, updatedAt: at, seen: bump(withSeen(b).seen, at) })
    for (const s of ['files', 'covers', 'positions'] as const) tx.objectStore(s).delete(id)
  }
  await tx.done
  store.del(`yer:${id}`)
  changed()
}

/** Başka cihazda silinen kitabı, buradaki yarım notla birlikte geri getirir. */
export async function rescue(id: string, file: Blob, markId: string, note: string) {
  const tx = (await db).transaction(['books', 'files', 'marks'], 'readwrite'), at = stamp()
  const b = await tx.objectStore('books').get(id), m = await tx.objectStore('marks').get(markId)
  if (m) tx.objectStore('marks').put({ ...m, note, deleted: false, updatedAt: at, seen: bump(withSeen(m).seen, at) })
  if (b) tx.objectStore('books').put({ ...b, deleted: false, updatedAt: at, seen: bump(withSeen(b).seen, at) })
  tx.objectStore('files').put(file, id)
  await tx.done
  changed()
}

/* ---------- kaldığın yer ---------- */
export interface Place { loc: string; fraction: number; label: string }
const normal = (p: Position | undefined): Position | undefined => p && (p.by ? p : { ...p, by: me, seen: { [me]: p.at } })

/** base: bu yer okunurken bilinen değişiklikler; verilmezse kayıttaki esas alınır. */
async function writePlace(id: string, p: Place, base?: Seen): Promise<Position> {
  const tx = (await db).transaction('positions', 'readwrite')
  const old = normal(await tx.store.get(id)), at = stamp()
  const next: Position = { bookId: id, loc: p.loc, fraction: p.fraction, label: p.label, at, by: me, seen: bump(base ?? old?.seen, at) }
  tx.store.put(next)
  await tx.done
  return next
}
// Sekme kapanırken veritabanına yazılamayan son yer bir sonraki açılışta tamamlanır.
const recovered = db.then(async () => {
  let keys: string[] = []
  try { keys = Object.keys(localStorage).filter(k => k.startsWith('yer:')) } catch { return }
  for (const k of keys) {
    try { const p = JSON.parse(store.get(k)!); if (typeof p.loc === 'string' && Number.isFinite(p.fraction)) await writePlace(k.slice(4), { ...p, label: String(p.label ?? '') }, p.seen && parseSeen(p.seen)) } catch (e) { console.warn(e) }
    store.del(k)
  }
}).catch(() => {})

/** Anında yazar; asıl kayıt için savePlace beklenir. */
export const notePlace = (id: string, p: Place, base?: Seen) => store.set(`yer:${id}`, JSON.stringify({ loc: p.loc, fraction: p.fraction, label: p.label, seen: base }))
/**
 * Burada okunan yeri kaydeder. base, ekranda duran yerin gördükleridir: başka bir sekme bu arada
 * diğer cihazın yerini almışsa o yer görülmüş sayılmaz ve sessizce ezilmez, sorulur.
 */
export async function savePlace(id: string, p: Place, base?: Seen): Promise<Position> {
  await recovered
  const note = store.get(`yer:${id}`)
  const saved = await writePlace(id, p, base)
  if (store.get(`yer:${id}`) === note) store.del(`yer:${id}`)
  changed()
  return saved
}
/** Diğer cihazın yerini olduğu gibi alır; burada okunmuş sayılmaz. */
export async function takePlace(id: string, r: RemotePosition): Promise<Position> {
  const p: Position = { bookId: id, loc: r.loc, fraction: r.fraction, label: r.label, at: r.at, by: r.by, seen: r.seen }
  store.del(`yer:${id}`)
  await (await db).put('positions', p)
  changed()
  return p
}
export const allPositions = async () => { await recovered; return (await (await db).getAll('positions')).map(p => normal(p)!) }
export const getPosition = async (id: string) => { await recovered; return normal(await (await db).get('positions', id)) }
export const putPosition = async (p: Position) => { await (await db).put('positions', p); changed() }

/* ---------- çizgi, not, yer imi ---------- */
export const allMarks = async () => (await (await db).getAll('marks')).map(withSeen)
export const marksOf = async (bookId: string) =>
  (await (await db).getAllFromIndex('marks', 'bookId', bookId)).filter(m => !m.deleted).sort((a, b) => a.fraction - b.fraction || a.createdAt - b.createdAt)
export async function addMark(m: Omit<Mark, 'id' | 'createdAt' | 'updatedAt' | 'seen'>): Promise<Mark> {
  const at = stamp(), mark: Mark = { ...m, id: crypto.randomUUID(), createdAt: at, updatedAt: at, seen: bump(undefined, at) }
  await (await db).put('marks', mark)
  changed()
  return mark
}
/** Güncel kaydın üstüne yazar. was: düzenlemeye başlarkenki not; bu arada değiştiyse iki metin de kalır. */
export async function editMark(id: string, patch: Partial<Pick<Mark, 'color' | 'note' | 'deleted'>>, was?: string) {
  const tx = (await db).transaction('marks', 'readwrite'), now = await tx.store.get(id), at = stamp()
  if (now) {
    const next = { ...now, ...patch }
    if (patch.note !== undefined && was !== undefined && now.note !== was) next.note = joinNotes(now.note, patch.note)
    tx.store.put({ ...next, updatedAt: at, seen: bump(withSeen(now).seen, at) })
  }
  await tx.done
  changed()
}

/** Diğer cihazların kayıtlarını tek seferde birleştirir; araya giren yerel değişiklik ezilmez. */
export async function applyRemote(books: Book[], marks: Mark[]) {
  const tx = (await db).transaction(['books', 'files', 'covers', 'positions', 'marks'], 'readwrite')
  const bs = tx.objectStore('books'), ms = tx.objectStore('marks')
  const haveB = new Map((await bs.getAll()).map(b => [b.id, withSeen(b)])), haveM = new Map((await ms.getAll()).map(m => [m.id, withSeen(m)]))
  const newB = new Set<string>(), newM = new Set<string>()
  for (const r of marks) { const m = mergeMark(haveM.get(r.id), r); if (m) { haveM.set(r.id, m); newM.add(r.id) } }
  for (const r of books) { const b = mergeBook(haveB.get(r.id), r); if (b) { haveB.set(r.id, b); newB.add(r.id) } }
  // Silinen kitaba başka cihazda, silmeden habersiz not alınmışsa kitap geri gelir; not kaybolmaz.
  const alive = new Set([...haveM.values()].filter(m => !m.deleted).map(m => m.bookId))
  for (const b of haveB.values()) if (b.deleted && alive.has(b.id)) {
    const at = stamp()
    haveB.set(b.id, { ...b, deleted: false, updatedAt: at, seen: bump(b.seen, at) })
    newB.add(b.id)
  }
  for (const id of newM) ms.put(haveM.get(id)!)
  for (const id of newB) {
    const b = haveB.get(id)!
    bs.put(b)
    if (b.deleted) for (const s of ['files', 'covers', 'positions'] as const) tx.objectStore(s).delete(id)
  }
  await tx.done
  if (newB.size || newM.size) changed()
}

/* ---------- ayarlar ---------- */
export const getKV = async <T,>(k: string) => (await db).get('kv', k) as Promise<T | undefined>
export const setKV = async (k: string, v: unknown) => { await (await db).put('kv', v, k) }

export function loadSettings(): Settings {
  try { return { ...defaultSettings, ...JSON.parse(store.get('ayarlar') ?? '{}') } } catch { return defaultSettings }
}
export const saveSettings = (s: Settings) => store.set('ayarlar', JSON.stringify(s))
