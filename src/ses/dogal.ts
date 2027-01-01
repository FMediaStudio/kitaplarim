import { DEPO, ORTAK, SESLER, type Dogal } from './liste'

/** Doğal seslerin indirilmesi, üretilmesi ve çalınması. */
const kok = () => new URL('./', document.baseURI).href
export const dogalMi = (v: string): v is `ses:${Dogal}` => v === 'ses:ema' || v === 'ses:okur'
export const adi = (v: `ses:${Dogal}`) => v.slice(4) as Dogal

/* ---------- indirme ---------- */
export interface Durum { hazir: Partial<Record<Dogal, boolean>>; eksik: Partial<Record<Dogal, number>>; inen: Dogal | null; oran: number }
let durum: Durum = { hazir: {}, eksik: {}, inen: null, oran: 0 }
const dinleyen = new Set<() => void>()
const yaz = (d: Partial<Durum>) => { durum = { ...durum, ...d }; dinleyen.forEach(f => f()) }
export const getDurum = () => durum
export const abone = (f: () => void) => { dinleyen.add(f); return () => { dinleyen.delete(f) } }

const eksikler = async (s: Dogal) => {
  const c = await caches.open(DEPO), out: [string, number][] = []
  for (const [d, n] of [...ORTAK, ...SESLER[s].dosya]) if (!await c.match(kok() + d)) out.push([kok() + d, n])
  return out
}
export async function yokla() {
  if (!('caches' in window)) return
  const hazir: Durum['hazir'] = {}, eksik: Durum['eksik'] = {}
  for (const s of Object.keys(SESLER) as Dogal[]) { const e = await eksikler(s); hazir[s] = !e.length; eksik[s] = e.reduce((t, x) => t + x[1], 0) }
  yaz({ hazir, eksik })
}
let kes: AbortController | null = null
export const durdur = () => kes?.abort()
/** Ses inip kullanıma hazırsa true, kullanıcı durdurduysa false. */
export async function indir(s: Dogal): Promise<boolean> {
  if (durum.inen) return false
  const me = kes = new AbortController()
  yaz({ inen: s, oran: 0 })
  try {
    const is = await eksikler(s), hepsi = is.reduce((t, x) => t + x[1], 0), c = await caches.open(DEPO)
    let gelen = 0
    for (const [url, boy] of is) {
      const r = await fetch(url, { signal: me.signal, cache: 'no-store' })
      if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`)
      const parca: Uint8Array<ArrayBuffer>[] = [], al = r.body.getReader()
      let n = 0
      for (;;) { const { done, value } = await al.read(); if (done) break; parca.push(value); n += value.length; gelen += value.length; yaz({ oran: Math.min(1, gelen / hepsi) }) }
      if (n !== boy) throw new Error(`${url}: ${n} bayt geldi, ${boy} bekleniyordu`)
      await c.put(url, new Response(new Blob(parca), { headers: { 'Content-Type': r.headers.get('Content-Type') ?? 'application/octet-stream' } }))
    }
    return true
  } catch (e) {
    if (me.signal.aborted) return false
    throw e
  } finally { yaz({ inen: null }); await yokla() }
}

/* ---------- üretme ---------- */
let isci: Worker | null = null, no = 0, suren: { no: number; anahtar: string } | null = null
let sirada: { anahtar: string; ileti: object }[] = []
const soz = new Map<string, { p: Promise<Float32Array>; bitti: boolean; ok(a: Float32Array): void; hata(e: Error): void }>()

const sifirla = (e: Error) => { isci?.terminate(); isci = null; suren = null; sirada = []; for (const s of soz.values()) s.hata(e); soz.clear() }
function pompa() {
  const x = !suren && sirada.shift()
  if (!x) return
  if (!isci) {
    isci = new Worker(new URL('./isci.ts', import.meta.url), { type: 'module' })
    isci.onerror = e => sifirla(new Error(e.message || 'ses işçisi açılmadı'))
    isci.onmessage = ({ data }) => {
      if (data.no !== suren?.no) return
      const s = soz.get(suren!.anahtar)
      if (data.hata) { soz.delete(suren!.anahtar); s?.hata(new Error(data.hata)) } else if (s) { s.bitti = true; s.ok(data.ses) }
      suren = null
      pompa()
    }
  }
  suren = { no: ++no, anahtar: x.anahtar }
  isci.postMessage({ ...x.ileti, no })
}
/** İlk metnin sesini verir; ötekiler sırayla arkadan hazırlanır. Artık istenmeyenler üretilmez. */
export function uret(ses: Dogal, metinler: string[], hiz: number): Promise<Float32Array> {
  const an = [...new Set(metinler)].map(m => ({ anahtar: `${ses}|${hiz}|${m}`, ileti: { ses, kok: kok(), metin: m, hiz } }))
  for (const k of [...soz.keys()]) if (k !== suren?.anahtar && !an.some(x => x.anahtar === k)) soz.delete(k)
  for (const { anahtar } of an) if (!soz.has(anahtar)) {
    let ok!: (a: Float32Array) => void, hata!: (e: Error) => void
    const p = new Promise<Float32Array>((a, b) => { ok = a; hata = b })
    p.catch(() => {})
    soz.set(anahtar, { p, bitti: false, ok, hata })
  }
  sirada = an.filter(x => x.anahtar !== suren?.anahtar && !soz.get(x.anahtar)!.bitti)
  const ilk = soz.get(an[0].anahtar)!.p
  pompa()
  return ilk
}
/** Dinleme bitince bellek boşalır; sonraki dinlemede ses yeniden açılır. */
export const kapat = () => sifirla(new Error('kapandı'))

/* ---------- çalma ---------- */
let ctx: AudioContext | null = null, calan: AudioBufferSourceNode | null = null
/** Dokunma anında çağrılmalı: tarayıcılar sesi ancak o zaman açıyor. */
export function uyandir() { try { ctx ??= new AudioContext({ sampleRate: 48000 }); if (ctx.state !== 'running') ctx.resume().catch(() => {}) } catch { /* ses çıkışı yok */ } }
export function sus() { try { calan?.stop() } catch { /* zaten bitti */ } calan = null }
/** Sesi sonuna (ve ardındaki kısa sessizliğe) kadar çalar. */
export async function cal(ses: Float32Array, ara: number): Promise<void> {
  uyandir()
  if (!ctx) throw new Error('ses çıkışı yok')
  sus()
  const b = ctx.createBuffer(1, ses.length + Math.max(1, Math.round(ara * 48000)), 48000)
  b.copyToChannel(ses as Float32Array<ArrayBuffer>, 0)
  const n = calan = ctx.createBufferSource()
  n.buffer = b
  n.connect(ctx.destination)
  await new Promise<void>(ok => { n.onended = () => ok(); n.start() })
}
