import { arindir, gurultu, harfler, kareler, konumlar, sapka, siralar, sozcukler } from './dil'
import { DEPO, SESLER, type Dogal } from './liste'

/** Doğal sesi ekranı dondurmadan üretir. İleti: { ses, kok, metin, hiz, no } → { no, ses: Float32Array } */
const ORTAK = ' !"%&\'(),-./:;?abcdefghijklmnopqrstuvwxyz'
const ABECE: Record<Dogal, string[]> = { ema: ['', '', ...ORTAK, ...'çöüğış'], okur: ['', '', ...ORTAK, ...'çğıöşüâîû'] }
const ADIM = 4, BOYUT = 64, KARE = 1920

const bytes = async (url: string) => {
  const c = await caches.open(DEPO).catch(() => null)
  const r = await c?.match(url) ?? await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return new Uint8Array(await r.arrayBuffer())
}

let ort: any, oku: ((s: string) => string) | undefined
const acik = new Map<Dogal, Promise<any[]>>()
async function hazirla(ses: Dogal, kok: string) {
  if (!ort) {
    const yol = new URL('ses/ort-1.30.0/', kok).href
    const m = await import(/* @vite-ignore */ `${yol}ort.wasm.min.mjs`)
    m.env.wasm.wasmPaths = yol
    m.env.wasm.wasmBinary = (await bytes(`${yol}ort-wasm-simd-threaded.wasm`)).buffer
    m.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1
    const w = (await WebAssembly.instantiate(await bytes(new URL('ses/normalizer-1/normalizer.wasm', kok).href), {})).instance.exports as any
    oku = s => {
      const b = new TextEncoder().encode(s), p = w.alloc(b.length)
      new Uint8Array(w.memory.buffer, p, b.length).set(b)
      w.normalize(p, b.length); w.dealloc(p, b.length)
      return new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.result_ptr(), w.result_len()))
    }
    ort = m
  }
  const out = []
  for (const [d] of SESLER[ses].dosya) out.push(await ort.InferenceSession.create(await bytes(new URL(d, kok).href), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }))
  return out
}

async function soyle(ses: Dogal, kok: string, metin: string, hiz: number): Promise<Float32Array> {
  if (!acik.has(ses)) {
    // Bellek için aynı anda tek ses açık durur.
    for (const [k, p] of acik) { acik.delete(k); for (const s of await p.catch(() => [])) await s.release() }
    const p = hazirla(ses, kok)
    acik.set(ses, p)
    p.catch(() => acik.delete(ses))
  }
  const [yazi, ureten, cozen] = await acik.get(ses)!
  const abece = ABECE[ses]
  let s = oku!(siralar(arindir(metin)))
  if (ses === 'okur') s = sapka(s.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase())
  s = harfler(s, new Set(abece))
  if (!s) return new Float32Array(0)
  const i64 = (a: ArrayLike<number>) => new ort.Tensor('int64', BigInt64Array.from(Array.from(a, BigInt)), [1, a.length])
  const f32 = (a: Float32Array, d = [1, a.length]) => new ort.Tensor('float32', a, d)
  const { cw, ilk, n } = sozcukler(s)
  const { h, dur } = await yazi.run({ ids: i64([...s].map(c => Math.max(1, abece.indexOf(c)))) })
  const sure = Float32Array.from(dur.data as Float32Array, x => x / hiz)
  const { T, fw, fp } = kareler(cw, n, sure)
  const noise = gurultu(ADIM * T * BOYUT)
  let z: any
  if (ses === 'ema') {
    const { cg, fg } = konumlar(cw, ilk, n, sure, fw, fp)
    const l = (await ureten.run({ h, cg: f32(cg), fg: f32(fg), cw: i64(cw), fw: i64(fw), noise: f32(noise, [1, ADIM, T, BOYUT]) })).latents.data as Float32Array
    const d = new Float32Array(BOYUT * T)
    for (let f = 0; f < T; f++) for (let k = 0; k < BOYUT; k++) d[k * T + f] = l[f * BOYUT + k]
    z = f32(d, [1, BOYUT, T])
  } else z = (await ureten.run({ h, dur: f32(sure), cw: i64(cw), wstart: i64(ilk), fw: i64(fw), fp: f32(fp), noise: f32(noise, [ADIM, 1, T, BOYUT]) })).z
  const a = (await cozen.run({ z })).audio.data as Float32Array
  return a.slice(0, T * KARE)
}

let sira = Promise.resolve()
self.onmessage = ({ data: d }) => {
  sira = sira.then(async () => {
    try { const ses = await soyle(d.ses, d.kok, d.metin, d.hiz); postMessage({ no: d.no, ses }, { transfer: [ses.buffer as ArrayBuffer] }) }
    catch (e) { postMessage({ no: d.no, hata: String((e as Error)?.message ?? e) }) }
  })
}
