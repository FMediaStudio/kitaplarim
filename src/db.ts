import { openDB, type DBSchema } from 'idb'
import { defaultSettings, type Book, type Mark, type Position, type Settings } from './types'

interface Schema extends DBSchema {
  books: { key: string; value: Book }
  files: { key: string; value: Blob }
  covers: { key: string; value: Blob }
  positions: { key: string; value: Position }
  marks: { key: string; value: Mark; indexes: { bookId: string } }
  kv: { key: string; value: unknown }
}

const db = openDB<Schema>('kitaplarim', 1, {
  upgrade(d) {
    d.createObjectStore('books', { keyPath: 'id' })
    d.createObjectStore('files')
    d.createObjectStore('covers')
    d.createObjectStore('positions', { keyPath: 'bookId' })
    d.createObjectStore('marks', { keyPath: 'id' }).createIndex('bookId', 'bookId')
    d.createObjectStore('kv')
  },
})

const listeners = new Set<() => void>()
export const onChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
const changed = () => listeners.forEach(f => f())

export const allBooks = async () => (await db).getAll('books')
export const getBook = async (id: string) => (await db).get('books', id)
export const putBook = async (b: Book) => { await (await db).put('books', b); changed() }

export const getFile = async (id: string) => (await db).get('files', id)
export const putFile = async (id: string, f: Blob) => { await (await db).put('files', f, id); changed() }
export const fileIds = async () => (await db).getAllKeys('files')
export const getCover = async (id: string) => (await db).get('covers', id)
export const putCover = async (id: string, f: Blob) => { await (await db).put('covers', f, id); changed() }

export const allPositions = async () => (await db).getAll('positions')
export const getPosition = async (id: string) => (await db).get('positions', id)
export const putPosition = async (p: Position) => { await (await db).put('positions', p); changed() }

export const allMarks = async () => (await db).getAll('marks')
export const marksOf = async (bookId: string) =>
  (await (await db).getAllFromIndex('marks', 'bookId', bookId)).filter(m => !m.deleted).sort((a, b) => a.fraction - b.fraction || a.createdAt - b.createdAt)
export const putMark = async (m: Mark) => { await (await db).put('marks', m); changed() }

export const getKV = async <T,>(k: string) => (await db).get('kv', k) as Promise<T | undefined>
export const setKV = async (k: string, v: unknown) => { await (await db).put('kv', v, k) }

export async function removeLocalFiles(id: string) {
  const d = await db
  await Promise.all([d.delete('files', id), d.delete('covers', id)])
  changed()
}

/** Silinen kitabın kaydı "silindi" olarak kalır ki diğer cihazlar da öğrensin. */
export async function deleteBook(id: string) {
  const b = await getBook(id), now = Date.now()
  if (!b) return
  for (const m of await marksOf(id)) await putMark({ ...m, deleted: true, updatedAt: now })
  await (await db).delete('positions', id)
  await removeLocalFiles(id)
  await putBook({ ...b, deleted: true, updatedAt: now })
}

export function loadSettings(): Settings {
  try { return { ...defaultSettings, ...JSON.parse(localStorage.getItem('ayarlar') ?? '{}') } } catch { return defaultSettings }
}
export const saveSettings = (s: Settings) => localStorage.setItem('ayarlar', JSON.stringify(s))
