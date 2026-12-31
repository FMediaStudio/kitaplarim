import type { Book, Mark, Position, RemotePosition } from './types'

export interface DeviceRecord { v: 1; device: string; books: Book[]; marks: Mark[] }
export interface DevicePositions { v: 1; device: string; positions: Record<string, Omit<RemotePosition, 'device'>> }

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const ID = /^[a-f0-9]{16}$/
const FORMATS = ['epub', 'pdf', 'mobi', 'azw3', 'fb2']
const COLORS = ['altin', 'mavi', 'pembe']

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
  return { v: 1, device: isStr(raw.device) ? raw.device : '', books, marks }
}

export function parsePositions(raw: unknown): Record<string, RemotePosition> {
  if (!isObj(raw) || raw.v !== 1 || !isObj(raw.positions)) return {}
  const device = isStr(raw.device) ? raw.device : 'Diğer cihaz'
  const out: Record<string, RemotePosition> = {}
  for (const [id, p] of Object.entries(raw.positions))
    if (ID.test(id) && isObj(p) && isStr(p.loc) && isNum(p.fraction) && isNum(p.at))
      out[id] = { loc: p.loc, fraction: p.fraction, at: p.at, label: isStr(p.label) ? p.label : '', device }
  return out
}

/** Aynı kaydın iki sürümünden yenisi kalır; silme de bir sürümdür. */
export function mergeNewest<T extends { id: string; updatedAt: number }>(local: T[], remote: T[]): T[] {
  const map = new Map(local.map(x => [x.id, x]))
  const changed: T[] = []
  for (const r of remote) {
    const l = map.get(r.id)
    if (!l || r.updatedAt > l.updatedAt) { map.set(r.id, r); changed.push(r) }
  }
  return changed
}

export const SAME_PLACE = 0.003

/**
 * Kaldığın yer kararı.
 * 'al': burada yeni okuma yok, diğer cihazın yeri geçerli.
 * 'sor': iki cihazda da ilerlenmiş ve yerler farklı.
 */
export function decide(mine: Position | undefined, theirs: RemotePosition | undefined): 'kal' | 'al' | 'sor' {
  if (!theirs) return 'kal'
  if (!mine) return 'al'
  if (theirs.at <= mine.base) return 'kal'
  if (mine.at <= mine.base) return theirs.at > mine.at ? 'al' : 'kal'
  return Math.abs(theirs.fraction - mine.fraction) > SAME_PLACE ? 'sor' : 'kal'
}
