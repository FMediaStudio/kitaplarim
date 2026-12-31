import * as db from './db'
import { decide, mergeNewest, parsePositions, parseRecord, type DevicePositions, type DeviceRecord } from './merge'
import type { Book, RemotePosition, SyncConfig } from './types'

const API = 'https://api.github.com'
const MAX_FILE = 100 * 1024 * 1024
const AUTO_DOWNLOAD = 30 * 1024 * 1024

export class SyncError extends Error {}

export type SyncState =
  | { kind: 'kapali' } | { kind: 'calisiyor' } | { kind: 'tamam'; at: number } | { kind: 'cevrimdisi' } | { kind: 'hata'; message: string }

let state: SyncState = { kind: 'kapali' }
const listeners = new Set<() => void>()
const setState = (s: SyncState) => { state = s; listeners.forEach(f => f()) }
export const getState = () => state
export const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

export const loadConfig = () => db.getKV<SyncConfig>('sync')
export const parseRepo = (s: string) => {
  const m = s.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '').match(/^([\w.-]+)\/([\w.-]+)$/)
  return m ? `${m[1]}/${m[2]}` : null
}

const toBase64 = (b: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok((r.result as string).split(',')[1] ?? '')
  r.onerror = () => no(r.error)
  r.readAsDataURL(b)
})

async function call(cfg: SyncConfig, path: string, init: RequestInit = {}, accept = 'application/vnd.github+json') {
  const res = await fetch(`${API}/repos/${cfg.repo}${path}`, {
    cache: 'no-store', ...init,
    headers: { Accept: accept, Authorization: `Bearer ${cfg.token}`, 'X-GitHub-Api-Version': '2022-11-28' },
  })
  if (res.status === 401) throw new SyncError('Erişim anahtarı geçersiz veya süresi dolmuş. Eşitleme ayarından yenisini gir.')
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
    const res = await call(cfg, `/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message, content, sha }) })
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
  if (old?.repo !== cfg.repo) for (const k of ['shas', 'uzakKonum', 'gonderilen']) await db.setKV(k, {})
  await db.setKV('sync', cfg)
  await sync()
}
export async function disconnect() {
  await db.setKV('sync', undefined)
  setState({ kind: 'kapali' })
}

export const remotePosition = async (bookId: string) =>
  ((await db.getKV<Record<string, RemotePosition>>('uzakKonum')) ?? {})[bookId]

const filePath = (b: Book) => `${b.id}.${b.format}`

async function pull(cfg: SyncConfig, files: Map<string, string>) {
  const shas = (await db.getKV<Record<string, string>>('shas')) ?? {}
  const remote = (await db.getKV<Record<string, RemotePosition>>('uzakKonum')) ?? {}
  const mine = [`${cfg.deviceId}.kayit.json`, `${cfg.deviceId}.konum.json`]
  const fresh = [...files].filter(([n, sha]) => !mine.includes(n) && n.endsWith('.json') && shas[n] !== sha)
  const got = await Promise.all(fresh.map(async ([name, sha]) => {
    const res = await call(cfg, `/contents/kayitlar/${name}`, {}, 'application/vnd.github.raw+json')
    if (!res.ok) throw fail(res, 'Diğer cihazın kaydı okunamadı')
    let data: unknown = null
    try { data = JSON.parse(await res.text()) } catch { /* bozuk dosya atlanır */ }
    return { name, sha, data }
  }))
  for (const { name, sha, data } of got) {
    if (name.endsWith('.konum.json')) {
      for (const [id, p] of Object.entries(parsePositions(data)))
        if (!remote[id] || p.at > remote[id].at) remote[id] = p
    } else {
      const rec = parseRecord(data)
      if (rec) {
        for (const b of mergeNewest(await db.allBooks(), rec.books)) {
          await db.putBook(b)
          if (b.deleted) await db.removeLocalFiles(b.id)
        }
        for (const m of mergeNewest(await db.allMarks(), rec.marks)) await db.putMark(m)
      }
    }
    shas[name] = sha
  }
  await db.setKV('uzakKonum', remote)
  await db.setKV('shas', shas)
}

async function push(cfg: SyncConfig, files: Map<string, string>, openBook: string | null) {
  const sent = (await db.getKV<Record<string, string>>('gonderilen')) ?? {}
  const remote = (await db.getKV<Record<string, RemotePosition>>('uzakKonum')) ?? {}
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

  // Diğer cihazda daha yeni bir yer varsa ve burada okunmadıysa sessizce alınır; açık kitabı okuma ekranı yönetir.
  for (const [id, r] of Object.entries(remote)) {
    if (id === openBook || (await db.getBook(id))?.deleted) continue
    if (decide(await db.getPosition(id), r) === 'al')
      await db.putPosition({ bookId: id, loc: r.loc, fraction: r.fraction, label: r.label, at: r.at, base: r.at })
  }
  const all = (await db.allPositions()).sort((a, b) => a.bookId < b.bookId ? -1 : 1)
  if (!all.length) return
  const out: DevicePositions = { v: 1, device: cfg.deviceName, positions: {} }
  for (const p of all) out.positions[p.bookId] = { loc: p.loc, fraction: p.fraction, label: p.label, at: p.at }
  await write(`${cfg.deviceId}.konum.json`, out)
  for (const p of all) {
    const now = await db.getPosition(p.bookId)
    if (now && now.base < p.at && decide(now, remote[p.bookId]) === 'kal') await db.putPosition({ ...now, base: p.at })
  }
}

async function pushFiles(cfg: SyncConfig) {
  const books = await db.allBooks()
  if (!books.length) return
  const there = await list(cfg, 'kitaplar')
  const local = new Set(await db.fileIds())
  for (const b of books) {
    const name = filePath(b), sha = there.get(name)
    if (b.deleted && sha)
      await call(cfg, `/contents/kitaplar/${name}`, { method: 'DELETE', body: JSON.stringify({ message: 'Kitap silindi', sha }) })
    else if (!b.deleted && !sha && local.has(b.id) && b.size <= MAX_FILE)
      await put(cfg, `kitaplar/${name}`, (await db.getFile(b.id))!, 'Kitap eklendi')
  }
  for (const b of books)
    if (!b.deleted && !local.has(b.id) && there.has(filePath(b)) && b.size <= AUTO_DOWNLOAD) await download(b)
}

export async function download(b: Book) {
  const cfg = await loadConfig()
  if (!cfg) throw new SyncError('Bu kitabın dosyası bu cihazda yok. Eşitlemeyi aç veya kitabı yeniden ekle.')
  const res = await call(cfg, `/contents/kitaplar/${filePath(b)}`, {}, 'application/vnd.github.raw+json')
  if (res.status === 404) throw new SyncError('Kitabın dosyası depoda yok. Eklediğin cihazda uygulamayı açıp eşitlenmesini bekle.')
  if (!res.ok) throw fail(res, 'Kitap indirilemedi')
  const file = await res.blob()
  if (file.size !== b.size) throw new SyncError('Kitap eksik indi. Bağlantını kontrol edip yeniden dene.')
  await db.putFile(b.id, file)
}

let openBook: string | null = null
export const setOpenBook = (id: string | null) => { openBook = id }

let running: Promise<void> | null = null
let again = false

/** Aynı anda tek eşitleme çalışır; bu sırada gelen istek bir sonrakine bırakılır. */
export function sync(): Promise<void> {
  if (running) { again = true; return running }
  running = (async () => {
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
        setState({ kind: 'tamam', at: Date.now() })
      } catch (e) {
        setState(e instanceof SyncError ? { kind: 'hata', message: e.message } : navigator.onLine
          ? { kind: 'hata', message: 'GitHub’a ulaşılamadı. Bağlantını kontrol et.' } : { kind: 'cevrimdisi' })
      }
    } while (again)
  })().finally(() => { running = null })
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
