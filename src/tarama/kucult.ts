/* eslint-disable @typescript-eslint/no-explicit-any */
/** Taranmış PDF'i bu cihazda küçültür ve istenirse yazısını tanır. Kitap hiçbir yere gönderilmez. */
import { loadPdfjs, pdfOptions, plain } from '../engine/foliate'
import type { PageJob, PageResult } from './isci'
import { PdfWriter, type Outline, type TextLine } from './yazPdf'

const url = (p: string) => new URL(p, document.baseURI).href
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0

/** Yalnızca fareli bilgisayarda: telefonun belleği ve gücü yetmez. */
export const canShrink = () => matchMedia('(pointer: fine)').matches && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) && typeof OffscreenCanvas === 'function'
export const ASK_FROM = 10 * 1024 * 1024

export interface Scan { pages: number; estimate: number; pictures: boolean; ratio: number; native: number; before: Blob; after: Blob }

class Helpers {
  private all: { w: Worker; busy: number }[]
  private waiting = new Map<number, [(r: PageResult) => void, (e: Error) => void]>()
  private id = 0
  constructor(n: number) {
    this.all = Array.from({ length: n }, () => {
      const me = { w: new Worker(new URL('./isci.ts', import.meta.url), { type: 'module' }), busy: 0 }
      me.w.onmessage = (e: MessageEvent<PageResult>) => {
        const p = this.waiting.get(e.data.id)
        this.waiting.delete(e.data.id); me.busy--
        if (e.data.error) p?.[1](new Error(e.data.error)); else p?.[0](e.data)
      }
      me.w.onerror = e => { for (const p of this.waiting.values()) p[1](new Error(e.message)); this.waiting.clear() }
      return me
    })
  }
  run(job: Omit<PageJob, 'id'>) {
    const t = this.all.reduce((a, b) => b.busy < a.busy ? b : a), id = ++this.id
    t.busy++
    return new Promise<PageResult>((ok, no) => { this.waiting.set(id, [ok, no]); t.w.postMessage({ ...job, id }, [job.bitmap]) })
  }
  stop() { for (const { w } of this.all) w.terminate(); for (const p of this.waiting.values()) p[1](new Error('durduruldu')); this.waiting.clear() }
}

async function openDoc(file: Blob) {
  const pdfjs = await loadPdfjs()
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...pdfOptions() }).promise as Promise<any>
}

/** 'print': sekme arkadayken de çizim sürer. */
async function render(pdf: any, n: number, ratio: number): Promise<{ bitmap: ImageBitmap; width: number; height: number }> {
  const page = await pdf.getPage(n), size = page.getViewport({ scale: 1 })
  const scale = Math.min(ratio, Math.sqrt(16e6 / (size.width * size.height))), viewport = page.getViewport({ scale })
  const c = document.createElement('canvas')
  c.width = Math.round(viewport.width); c.height = Math.round(viewport.height)
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  await page.render({ canvas: c, canvasContext: g, viewport, intent: 'print' }).promise
  const bitmap = await createImageBitmap(c)
  c.width = c.height = 0
  page.cleanup()
  return { bitmap, width: size.width, height: size.height }
}

/** Birkaç sayfaya bakar. Yazısı olan ya da sayfaları resim olmayan PDF için null döner. */
export async function inspect(file: Blob): Promise<Scan | null> {
  const pdf = await openDoc(file), help = new Helpers(3)
  try {
    const { OPS } = await loadPdfjs(), total: number = pdf.numPages
    const picks = [...new Set(Array.from({ length: 7 }, (_, i) => clamp(Math.round(total * (i + .5) / 7) + 1, 1, total)))], scales: number[] = []
    for (const n of picks) {
      const page = await pdf.getPage(n), text = await page.getTextContent()
      if (text.items.map((i: any) => i.str ?? '').join('').trim().length > 20) return null
      const ops = await page.getOperatorList(), v = page.getViewport({ scale: 1 })
      let widest = 0
      ops.fnArray.forEach((f: number, i: number) => {
        const a = ops.argsArray[i]
        if (f === OPS.paintImageXObject) widest = Math.max(widest, Math.max(a[1], a[2]) / Math.max(v.width, v.height))
        else if (f === OPS.paintImageMaskXObject || f === OPS.paintInlineImageXObject) widest = Math.max(widest, Math.max(a[0]?.width ?? 0, a[0]?.height ?? 0) / Math.max(v.width, v.height))
      })
      if (widest) scales.push(widest)
    }
    if (scales.length < picks.length * .7) return null
    // Harfler siyah-beyazda tırtıklanmasın diye sayfa, taramanın bir buçuk katı büyüklükte çizilir.
    const first = (await pdf.getPage(picks[0])).getViewport({ scale: 1 }), native = median(scales)
    const ratio = native * clamp(4050 / (native * Math.max(first.width, first.height)), 1, 1.5)
    const done = await Promise.all(picks.map(async n => {
      const { bitmap } = await render(pdf, n, ratio)
      return help.run({ bitmap, native: ratio / native, ocr: false, preview: true })
    }))
    // Örnek olarak yazısı bol bir sayfa gösterilir.
    const sample = [...done].sort((a, b) => Number(a.kind === 'jpeg') - Number(b.kind === 'jpeg') || b.black - a.black)[0]
    const bytes = done.reduce((s, r) => s + r.data.length, 0) / done.length + 3000
    return { pages: total, estimate: bytes * total, pictures: done.filter(r => r.kind === 'jpeg').length > done.length * .4, ratio, native: ratio / native, before: sample.before!, after: sample.after! }
  } finally { help.stop(); pdf.loadingTask.destroy() }
}

/** Tanınan satırlar. Aynı sayfadaki gövde satırları aynı puntoda yazılır ki "Metin" görünümü paragrafları doğru kursun. */
export function textLines(blocks: any[] | null, scale: number, height: number): TextLine[] {
  const rows = (blocks ?? []).flatMap(b => b.paragraphs ?? []).flatMap((p: any) => p.lines ?? []).map((l: any) => ({
    words: (l.words ?? []).filter((w: any) => w.text?.trim() && w.confidence > 25 && w.bbox.x1 > w.bbox.x0),
    y: (l.baseline.y0 + l.baseline.y1) / 2, h: l.rowAttributes?.rowHeight || l.bbox.y1 - l.bbox.y0,
  })).filter(l => l.words.length)
  const body = median(rows.flatMap(l => l.words.map(() => l.h)))
  return rows.map(l => ({
    y: height - l.y * scale, size: Math.max(2, (Math.abs(l.h - body) < body * .3 ? body : l.h) * scale),
    words: l.words.map((w: any) => ({ text: w.text.normalize('NFC'), x0: w.bbox.x0 * scale, x1: w.bbox.x1 * scale })),
  }))
}

async function readers(n: number, all: any[], signal: AbortSignal) {
  const { createWorker } = await import('tesseract.js'), base = url('yazi/')
  const opt = { workerPath: `${base}worker.min.js`, corePath: base.slice(0, -1), langPath: base.slice(0, -1), gzip: true, cacheMethod: 'none', workerBlobURL: false, errorHandler: () => {} }
  // İlki dosyaları indirir, ötekiler hazır bulur.
  const make = async () => { const w = await createWorker('tur', 1, opt); await w.setParameters({ tessedit_pageseg_mode: '3' as any, user_defined_dpi: '400' }); if (signal.aborted) w.terminate(); else all.push(w) }
  await make()
  await Promise.all(Array.from({ length: n - 1 }, make))
}

async function outline(pdf: any): Promise<Outline[]> {
  const walk = async (items: any[]): Promise<Outline[]> => Promise.all((items ?? []).map(async it => {
    let page = -1
    try { const d = typeof it.dest === 'string' ? await pdf.getDestination(it.dest) : it.dest; if (d) page = await pdf.getPageIndex(d[0]) } catch { /* hedefi olmayan başlık */ }
    return { title: plain(it.title), page, items: await walk(it.items) }
  }))
  return walk(await pdf.getOutline().catch(() => []))
}

export async function shrink(file: Blob, scan: Scan, o: { name: string; ocr: boolean; signal: AbortSignal; progress(done: number): void; renamed?: boolean }): Promise<Blob> {
  const cores = navigator.hardwareConcurrency || 4, memory = (navigator as any).deviceMemory ?? 8
  const lanes = clamp(Math.floor(cores * .5), 1, memory < 8 ? 3 : 8)
  const pdf = await openDoc(file), help = new Helpers(Math.min(3, lanes))
  const ocr: any[] = [], over = new AbortController()
  // Dosya inmeyi beklerken de durdurulabilsin.
  const halt = new Promise<never>((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason), { once: true }))
  halt.catch(() => {})
  try {
    o.signal.throwIfAborted()
    if (o.ocr) await Promise.race([readers(lanes, ocr, over.signal), halt])
    const out = new PdfWriter(), toc = await outline(pdf), { info } = await pdf.getMetadata().catch(() => ({ info: {} }))
    let next = 1, done = 0, drawing: Promise<unknown> = Promise.resolve()
    const lane = async (k: number) => {
      while (next <= pdf.numPages) {
        o.signal.throwIfAborted()
        const n = next++
        // Çizim sırayla, temizleme ve yazı tanıma aynı anda yapılır.
        const drawn = drawing.then(() => render(pdf, n, scan.ratio))
        drawing = drawn.catch(() => {})
        const { bitmap, width, height } = await drawn
        const r = await help.run({ bitmap, native: scan.native, ocr: o.ocr, preview: false })
        let lines: TextLine[] = []
        if (r.pbm) lines = textLines((await ocr[k].recognize(new Blob([r.pbm as BlobPart]), {}, { text: false, blocks: true })).data.blocks, width / r.w, height)
        o.signal.throwIfAborted()
        out.add(n - 1, { width, height, kind: r.kind, iw: r.iw, ih: r.ih, data: r.data, lines })
        o.progress(++done)
      }
    }
    await Promise.race([Promise.all(Array.from({ length: lanes }, (_, k) => lane(k))), halt])
    const title = plain(info?.Title)
    return out.finish({ title: !o.renamed && title && !/^(untitled|microsoft word)/i.test(title) ? title : o.name, author: plain(info?.Author) }, toc)
  } finally {
    over.abort()
    help.stop()
    for (const w of ocr) w.terminate()
    pdf.loadingTask.destroy()
  }
}
