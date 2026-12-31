import type { Book, Mark, Position, RemotePosition, Seen } from './types'

export interface DeviceRecord { v: 1; device: string; books: Book[]; marks: Mark[] }
export interface DevicePositions { v: 1; device: string; positions: Record<string, Omit<RemotePosition, 'device'>> }

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const ID = /^[a-f0-9]{16}$/
const DEVICE = /^[a-f0-9]{8}$/
const FORMATS = ['epub', 'pdf', 'mobi', 'azw3', 'fb2']
const COLORS = ['altin', 'mavi', 'pembe']

export const parseSeen = (x: unknown): Seen => {
  const out: Seen = {}
  if (isObj(x)) for (const [k, v] of Object.entries(x)) if (DEVICE.test(k) && isNum(v) && v > 0 && v < Number.MAX_SAFE_INTEGER / 2) out[k] = v
  return out
}

/** Depodan gelen dosya bozuk ya da eski olabilir: yalnızca biçimi doğru kayıtlar alınır. */
export function parseRecord(raw: unknown): DeviceRecord | null {
  if (!isObj(raw) || raw.v !== 1) return null
  const books = (Array.isArray(raw.books) ? raw.books : []).filter((b): b is Book =>
    isObj(b) && isStr(b.id) && ID.test(b.id) && isStr(b.title) && isStr(b.author) && isStr(b.lang)
    && FORMATS.includes(b.format as string) && isNum(b.size) && isNum(b.addedAt) && isNum(b.updatedAt))
  const marks = (Array.isArray(raw.marks) ? raw.marks : []).filter((m): m is Mark =>
    isObj(m) && isStr(m.id) && isStr(m.bookId) && ID.test(m.bookId) && (m.kind === 'line' || m.kind === 'bookmark')
    && isStr(m.loc) && isStr(m.text) && isStr(m.note) && isStr(m.label) && COLORS.includes(m.color as string)
    && isNum(m.fraction) && isNum(m.createdAt) && isNum(m.updatedAt))
  const clean = <T extends Versioned>(x: T): T => withSeen({ ...x, seen: parseSeen(x.seen) })
  return { v: 1, device: isStr(raw.device) ? raw.device : '', books: books.map(clean), marks: marks.map(clean) }
}

export function parsePositions(raw: unknown): Record<string, RemotePosition> {
  if (!isObj(raw) || raw.v !== 1 || !isObj(raw.positions)) return {}
  const device = isStr(raw.device) ? raw.device : 'Diğer cihaz'
  const out: Record<string, RemotePosition> = {}
  for (const [id, p] of Object.entries(raw.positions)) {
    if (!ID.test(id) || !isObj(p) || !isStr(p.loc) || !isNum(p.fraction) || !isNum(p.at) || !isStr(p.by) || !DEVICE.test(p.by)) continue
    const seen = parseSeen(p.seen)
    if (Object.keys(seen).length) out[id] = { loc: p.loc, fraction: p.fraction, at: p.at, label: isStr(p.label) ? p.label : '', by: p.by, seen, device }
  }
  return out
}

/*
 * Kim yeni? Cihaz saatleri yanlış olabildiği için saate bakılmaz. Her kayıt, hangi cihazın
 * kaçıncı değişikliğini gördüğünü taşır. Biri diğerinin gördüğü her şeyi gördüyse yenidir;
 * ikisi de diğerini görmediyse aynı anda değişmişlerdir ve hiçbiri sessizce atılmaz.
 */
export function order(a: Seen = {}, b: Seen = {}): 'ayni' | 'yeni' | 'eski' | 'ayri' {
  const more = (x: Seen, y: Seen) => Object.keys(x).some(k => x[k] > (y[k] ?? 0))
  const am = more(a, b), bm = more(b, a)
  return am ? bm ? 'ayri' : 'yeni' : bm ? 'eski' : 'ayni'
}
export function union(a: Seen = {}, b: Seen = {}): Seen {
  const out = { ...a }
  for (const [k, v] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, v)
  return out
}

interface Versioned { updatedAt: number; deleted?: boolean; seen?: Seen }
/** İlk sürümden kalan kayıtlarda bu bilgi yoktur; onlar kendi aralarında saate göre sıralanır. */
export const withSeen = <T extends Versioned>(x: T): T => x.seen && Object.keys(x.seen).length ? x : { ...x, seen: { '00000000': x.updatedAt } }
const text = (x: Versioned) => JSON.stringify(Object.entries(x).filter(([k]) => k !== 'seen').sort(([a], [b]) => a < b ? -1 : 1))
/** Saklanacak yeni sürümü verir; yerelde bir şey değişmeyecekse null. */
function mergeOne<T extends Versioned>(l: T | undefined, r: T, join: (older: T, newer: T) => T): T | null {
  if (!l) return r
  const o = order(l.seen, r.seen)
  if (o === 'yeni') return null
  // Aynı değişiklikler farklı sırayla birleşmiş olabilir: bütün cihazlar aynı metni seçer.
  if (o === 'ayni') return text(r) > text(l) ? r : null
  if (o === 'eski') return r
  const seen = union(l.seen, r.seen)
  if (!l.deleted !== !r.deleted) return { ...(l.deleted ? r : l), seen } // biri silmiş, diğeri kullanmış: kalır
  const [older, newer] = l.updatedAt < r.updatedAt || l.updatedAt === r.updatedAt && text(l) < text(r) ? [l, r] : [r, l]
  return { ...join(older, newer), seen }
}
export const mergeBook = (l: Book | undefined, r: Book) => mergeOne(l, r, (_, n) => n)
export const joinNotes = (a: string, b: string) => a.includes(b) ? a : b.includes(a) ? b : [...new Set([...a.split('\n\n'), ...b.split('\n\n')])].filter(Boolean).join('\n\n')
export const mergeMark = (l: Mark | undefined, r: Mark) => mergeOne(l, r, (o, n) => ({ ...n, note: joinNotes(o.note, n.note) }))

export const SAME_PLACE = 0.003

/**
 * Kaldığın yer kararı.
 * take: diğer cihazın yeri buradakini görmüş ve ilerletmiş, sessizce alınır.
 * ask: iki cihazda da birbirinden habersiz okunmuş ve yerler farklı, kullanıcıya sorulur.
 * seen: aynı yerdeler, yalnızca görülenler birleştirilir.
 */
export function settle(mine: Position | undefined, others: RemotePosition[], me: string): { take?: RemotePosition; ask?: RemotePosition; seen?: Seen } {
  let cur: Position | RemotePosition | undefined = mine, take: RemotePosition | undefined, ask: RemotePosition | undefined, seen: Seen | undefined
  const list = [...others].sort((a, b) => b.at - a.at || (a.by < b.by ? -1 : 1))
  for (const r of list) if (!cur || order(cur.seen, r.seen) === 'eski') cur = take = r
  if (!cur) return {}
  for (const r of list) {
    if (order(cur!.seen, r.seen) !== 'ayri') continue
    if (cur!.by !== me) { if (r.at > cur!.at) cur = take = r } // burada okunmamış: en son okunan yer
    else if (Math.abs(r.fraction - cur!.fraction) > SAME_PLACE) ask ??= r
    else seen = union(seen ?? cur!.seen, r.seen)
  }
  return { take, ask, seen: ask || take ? undefined : seen }
}
