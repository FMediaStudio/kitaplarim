import * as db from './db'
import { gitSha } from './hash'
import { parsePositions, parseRecord, settle, type DevicePositions, type DeviceRecord } from './merge'
import type { Book, Mark, RemotePosition, SyncConfig } from './types'

const API = 'https://api.github.com'
export const MAX_FILE = 100 * 1024 * 1024
/** GitHub tek istekte büyük dosya almıyor (48 MB reddedildi); daha büyük kitap bu boyda parçalarla gider. */
const PART = 10 * 1024 * 1024
const AUTO_DOWNLOAD = 30 * 1024 * 1024

export class SyncError extends Error {
  /** Kullanıcı bir şey yapmadan düzelmeyecekse yeniden denenmez. */
  constructor(message: string, readonly retry = true) { super(message) }
}

export type SyncState =
  | { kind: 'kapali' } | { kind: 'calisiyor' } | { kind: 'tamam'; at: number } | { kind: 'cevrimdisi' } | { kind: 'hata'; message: string }

let state: SyncState = { kind: 'kapali' }
const listeners = new Set<() => void>()
const setState = (s: SyncState) => { state = s; listeners.forEach(f => f()) }
export const getState = () => state
export const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

export const loadConfig = async () => { const c = await db.getKV<SyncConfig>('sync'); return c && { ...c, deviceId: db.me } }
export { parseRepo } from './pair'

const toBase64 = (b: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok((r.result as string).split(',')[1] ?? '')
  r.onerror = () => no(r.error)
  r.readAsDataURL(b)
})

/** bytes: gidecek veya gelecek dosyanın boyu; yanıt gelmezse süre ona göre dolar. */
async function call(cfg: SyncConfig, path: string, init: RequestInit = {}, accept = 'application/vnd.github+json', bytes = 0) {
  const res = await fetch(`${API}/repos/${cfg.repo}${path}`, {
    cache: 'no-store', signal: AbortSignal.timeout(30_000 + bytes / 20), ...init,
    headers: { Accept: accept, Authorization: `Bearer ${cfg.token}`, 'X-GitHub-Api-Version': '2022-11-28' },
  })
  if (res.status === 401) throw new SyncError('Erişim anahtarı geçersiz veya süresi dolmuş. Eşitleme ayarından yenisini gir.', false)
  if (res.status === 403 || res.status === 429) throw new SyncError('GitHub isteği reddetti. Anahtarın "Contents: Read and write" izni olduğundan emin ol veya biraz sonra yeniden dene.')
  return res
}

const fail = (res: Response, ne: string) => new SyncError(`${ne} (GitHub yanıtı: ${res.status}).`)

interface Entry { name: string; sha: string }
async function list(cfg: SyncConfig, dir: string): Promise<Map<string, string>> {
  const res = await call(cfg, `/contents/${dir}`)
  if (res.status === 404) return new Map()
  if (!res.ok) throw fail(res, 'Depo okunamadı')
  return new Map((await res.json() as Entry[]).map(e => [e.name, e.sha]))
}

async function put(cfg: SyncConfig, path: string, body: Blob, message: string, sha?: string): Promise<string> {
  const content = await toBase64(body)
  for (let i = 0; ; i++) {
    const res = await call(cfg, `/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message, content, sha }) }, undefined, content.length)
    if (res.ok) return (await res.json()).content.sha
    // Başka bir cihaz aynı anda yazdıysa güncel sürümü öğrenip yeniden denenir.
    if ((res.status !== 409 && res.status !== 422) || i >= 4) throw fail(res, 'Kaydedilemedi')
    await new Promise(r => setTimeout(r, 300 * 2 ** i))
    const now = await call(cfg, `/contents/${path}`)
    sha = now.ok ? (await now.json()).sha : undefined
  }
}

export async function verify(cfg: SyncConfig) {
  const res = await call(cfg, '')
  if (res.status === 404) throw new SyncError('Depo bulunamadı ya da anahtarın bu depoya yetkisi yok.')
  if (!res.ok) throw fail(res, 'Depoya bağlanılamadı')
  const repo = await res.json()
  if (!repo.private) throw new SyncError('Bu depo herkese açık. Kitapların görünmemesi için gizli (private) bir depo kullan.')
  if (repo.permissions && !repo.permissions.push) throw new SyncError('Anahtar bu depoya yazamıyor. "Contents: Read and write" izni ver.')
}

export async function connect(cfg: SyncConfig) {
  await verify(cfg)
  const old = await loadConfig()
  if (old?.repo !== cfg.repo) for (const k of ['shas', 'uzakYer', 'gonderilen']) await db.setKV(k, {})
  await db.setKV('sync', cfg)
  await sync()
}
export async function disconnect() {
  await db.setKV('sync', undefined)
  setState({ kind: 'kapali' })
}

/** Kitap → cihaz → o cihazda kalınan yer. */
type Places = Record<string, Record<string, RemotePosition>>
const places = async () => await db.getKV<Places>('uzakYer') ?? {}
export const remotePositions = async (bookId: string) => Object.values((await places())[bookId] ?? {})

const filePath = (b: Book) => `${b.id}.${b.format}`
/** Kitabın depodaki dosya adları: küçük kitapta tek dosya, büyükte sıralı parçalar. */
export function partNames(b: Pick<Book, 'id' | 'format' | 'size'>): string[] {
  const name = `${b.id}.${b.format}`, n = Math.ceil(b.size / PART)
  return n <= 1 ? [name] : Array.from({ length: n }, (_, i) => `${name}.${i + 1}-${n}`)
}
/** Dosyanın tamamı depodaysa adları, değilse null. Eski sürüm büyük kitabı da tek dosya yazmış olabilir. */
const stored = (b: Book, there: Map<string, string>) => there.has(filePath(b)) ? [filePath(b)] : partNames(b).every(n => there.has(n)) ? partNames(b) : null

async function pull(cfg: SyncConfig, files: Map<string, string>) {
  const stored = await db.getKV<Places>('uzakYer'), remote = stored ?? {}
  const shas = stored ? await db.getKV<Record<string, string>>('shas') ?? {} : {}
  const sent = await db.getKV<Record<string, string>>('gonderilen') ?? {}
  // Kendi dosyası yalnızca bu cihaz onu daha önce yazmadıysa okunur (veriler silinip yeniden bağlanıldıysa).
  const fresh = [...files].filter(([n, sha]) => /^[a-f0-9]{8}\.(kayit|konum)\.json$/.test(n) && !sent[n] && shas[n] !== sha)
  const got = await Promise.all(fresh.map(async ([name, sha]) => {
    const res = await call(cfg, `/contents/kayitlar/${name}`, {}, 'application/vnd.github.raw+json', 2e6)
    if (res.status === 404) return null // bu arada silinmiş olabilir
    if (!res.ok) throw fail(res, 'Diğer cihazın kaydı okunamadı')
    let data: unknown = null
    try { data = JSON.parse(await res.text()) } catch { /* bozuk dosya atlanır */ }
    return { name, sha, data }
  }))
  if (!got.length && stored) return
  const books: Book[] = [], marks: Mark[] = []
  for (const g of got) {
    if (!g) continue
    const device = g.name.slice(0, 8)
    if (g.name.endsWith('.konum.json')) {
      for (const p of Object.values(remote)) delete p[device]
      for (const [id, p] of Object.entries(parsePositions(g.data))) (remote[id] ??= {})[device] = p
    } else {
      const rec = parseRecord(g.data)
      if (rec) { books.push(...rec.books); marks.push(...rec.marks) }
    }
    shas[g.name] = g.sha
  }
  await db.applyRemote(books, marks)
  await db.setKV('uzakYer', remote)
  await db.setKV('shas', shas)
}

async function push(cfg: SyncConfig, files: Map<string, string>, openBook: string | null) {
  const sent = await db.getKV<Record<string, string>>('gonderilen') ?? {}
  const write = async (name: string, data: unknown) => {
    const text = JSON.stringify(data)
    if (sent[name] === text && files.has(name)) return
    await put(cfg, `kayitlar/${name}`, new Blob([text]), 'Eşitleme', files.get(name))
    sent[name] = text
    await db.setKV('gonderilen', sent)
  }
  const byId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : 1
  const record: DeviceRecord = { v: 1, device: cfg.deviceName, books: (await db.allBooks()).sort(byId), marks: (await db.allMarks()).sort(byId) }
  if (record.books.length || record.marks.length) await write(`${cfg.deviceId}.kayit.json`, record)

  // Diğer cihaz buradaki yeri görüp ilerlettiyse sessizce alınır; açık kitabı okuma ekranı yönetir.
  const live = new Set(record.books.filter(b => !b.deleted).map(b => b.id))
  for (const [id, r] of Object.entries(await places())) {
    if (id === openBook || !live.has(id)) continue
    const mine = await db.getPosition(id), d = settle(mine, Object.values(r), db.me)
    if (d.take) await db.takePlace(id, d.take)
    else if (d.seen && mine) await db.putPosition({ ...mine, seen: d.seen })
  }
  const all = (await db.allPositions()).filter(p => live.has(p.bookId)).sort((a, b) => a.bookId < b.bookId ? -1 : 1)
  if (!all.length && !files.has(`${cfg.deviceId}.konum.json`)) return
  const out: DevicePositions = { v: 1, device: cfg.deviceName, positions: {} }
  for (const p of all) out.positions[p.bookId] = { loc: p.loc, fraction: p.fraction, label: p.label, at: p.at, by: p.by, seen: p.seen }
  await write(`${cfg.deviceId}.konum.json`, out)
}

async function pushFiles(cfg: SyncConfig) {
  const books = await db.allBooks()
  if (!books.length) return
  const there = await list(cfg, 'kitaplar'), local = new Set(await db.fileIds())
  // Bir kitaptaki sorun diğerlerini durdurmaz; hata en sonda bildirilir.
  let error: unknown
  const each = async (f: () => Promise<unknown>) => { try { await f() } catch (e) { if (e instanceof SyncError && !e.retry) throw e; error ??= e } }
  for (const b of books) {
    if (b.deleted) {
      for (const [name, sha] of there) if (name === filePath(b) || name.startsWith(`${filePath(b)}.`))
        await each(() => call(cfg, `/contents/kitaplar/${name}`, { method: 'DELETE', body: JSON.stringify({ message: 'Kitap silindi', sha }) }))
    } else if (!stored(b, there) && local.has(b.id) && b.size <= MAX_FILE) {
      // Yarıda kalan yükleme, depodaki parçalar atlanarak sürer.
      await each(async () => {
        const file = (await db.getFile(b.id))!, names = partNames(b)
        for (const [i, name] of names.entries())
          if (!there.has(name)) await put(cfg, `kitaplar/${name}`, names.length > 1 ? file.slice(i * PART, (i + 1) * PART) : file, 'Kitap eklendi')
      })
    }
  }
  for (const b of books)
    if (!b.deleted && !local.has(b.id) && b.size <= AUTO_DOWNLOAD && stored(b, there)) await each(() => download(b, there))
  if (error) throw error
}

export async function download(b: Book, there?: Map<string, string>) {
  const cfg = await loadConfig()
  if (!cfg) throw new SyncError('Bu kitabın dosyası bu cihazda yok. Eşitlemeyi aç veya kitabı yeniden ekle.')
  there ??= await list(cfg, 'kitaplar')
  const names = stored(b, there), all = partNames(b), here = all.filter(n => there.has(n)).length
  if (!names && b.size > MAX_FILE) throw new SyncError('Bu kitap 100 MB’tan büyük olduğu için eşitlenmiyor. Dosyasını bu cihaza kopyalayıp “Kitap ekle” ile seç; kaldığın yer ve çizgilerin gelir.')
  if (!names && here) throw new SyncError(`Kitap diğer cihazından hâlâ yükleniyor (${here} / ${all.length}). Orada uygulamayı açık tut, sonra yeniden dene.`)
  const gone = () => new SyncError('Kitabın dosyası depoda yok. Eklediğin cihazda uygulamayı açıp eşitlenmesini bekle ya da kitabı yeniden ekle.')
  if (!names) throw gone()
  const parts: Blob[] = []
  for (const name of names) {
    const res = await call(cfg, `/contents/kitaplar/${name}`, {}, 'application/vnd.github.raw+json', names.length > 1 ? PART : b.size)
    if (res.status === 404) throw gone()
    if (!res.ok) throw fail(res, 'Kitap indirilemedi')
    const part = await res.blob()
    if (await gitSha(part) !== there.get(name)) throw new SyncError('Kitap eksik indi. Bağlantını kontrol edip yeniden dene.')
    parts.push(part)
  }
  await db.putFile(b.id, parts.length > 1 ? new Blob(parts) : parts[0])
}

let openBook: string | null = null
export const setOpenBook = (id: string | null) => { openBook = id }

let running: Promise<void> | null = null
let again = false, failures = 0

/** Aynı anda tek eşitleme çalışır; bu sırada gelen istek bir sonrakine bırakılır. */
export function sync(): Promise<void> {
  if (running) { again = true; return running }
  const alone = (f: () => Promise<void>) => navigator.locks ? navigator.locks.request('esitleme', f).then(() => {}) : f() // iki sekme aynı anda yazmasın
  running = alone(async () => {
    do {
      again = false
      const cfg = await loadConfig()
      if (!cfg) { setState({ kind: 'kapali' }); return }
      if (!navigator.onLine) { setState({ kind: 'cevrimdisi' }); return }
      setState({ kind: 'calisiyor' })
      try {
        const files = await list(cfg, 'kayitlar')
        await pull(cfg, files)
        await push(cfg, files, openBook)
        // Kaldığın yer hazır; büyük dosyalar arkadan gelebilir.
        listeners.forEach(f => f())
        await pushFiles(cfg)
        failures = 0
        setState({ kind: 'tamam', at: Date.now() })
      } catch (e) {
        if (!(e instanceof SyncError) || e.retry) syncSoon(Math.min(15, 2 ** failures++) * 60_000)
        setState(e instanceof SyncError ? { kind: 'hata', message: e.message } : navigator.onLine
          ? { kind: 'hata', message: 'GitHub’a ulaşılamadı. Bağlantını kontrol et.' } : { kind: 'cevrimdisi' })
      }
    } while (again)
  }).finally(() => { running = null })
  return running
}

let timer = 0
export const syncSoon = (ms = 8000) => { clearTimeout(timer); timer = window.setTimeout(sync, ms) }

export function startAutoSync() {
  sync()
  addEventListener('online', () => sync())
  addEventListener('offline', () => { if (state.kind !== 'kapali') setState({ kind: 'cevrimdisi' }) })
  document.addEventListener('visibilitychange', () => { sync() })
}
