import { encodeG4 } from './g4'
import { cleanPage, toPbm } from './temizle'

export interface PageJob { id: number; bitmap: ImageBitmap; native: number; ocr: boolean; preview: boolean }
export interface PageResult { id: number; w: number; h: number; kind: 'g4' | 'jpeg'; iw: number; ih: number; data: Uint8Array; black: number; pbm?: Uint8Array; before?: Blob; after?: Blob; error?: string }

const canvas = (w: number, h: number) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })!] as const }

async function work({ id, bitmap, native, ocr, preview }: PageJob): Promise<[PageResult, Transferable[]]> {
  const { width: w, height: h } = bitmap, [c, g] = canvas(w, h)
  g.drawImage(bitmap, 0, 0)
  const clean = cleanPage(g.getImageData(0, 0, w, h).data, w, h)
  const out: PageResult = { id, w, h, kind: 'g4', iw: w, ih: h, data: new Uint8Array(), black: clean.black }
  if (clean.picture) {
    const iw = Math.round(w / Math.max(1, native)), ih = Math.round(h / Math.max(1, native)), [s, sg] = canvas(iw, ih)
    sg.imageSmoothingQuality = 'high'
    sg.drawImage(bitmap, 0, 0, iw, ih)
    out.kind = 'jpeg'; out.iw = iw; out.ih = ih
    out.data = new Uint8Array(await (await s.convertToBlob({ type: 'image/jpeg', quality: .82 })).arrayBuffer())
  } else out.data = encodeG4(clean.px, w, h)
  if (ocr && clean.black > .0004 && clean.black < .35) out.pbm = toPbm(clean.px, w, h)
  if (preview) {
    // Sayfanın ortasından, yazının okunacağı büyüklükte bir parça.
    const pw = Math.round(w * .5), ph = Math.round(pw * .62), x = Math.round(w * .12), y = Math.round(Math.max(0, (h - ph) * .4)), sh = Math.min(ph, h - y)
    const [p, pg] = canvas(600, 372)
    pg.imageSmoothingQuality = 'high'
    pg.drawImage(c, x, y, pw, sh, 0, 0, 600, 372)
    out.before = await p.convertToBlob({ type: 'image/png' })
    if (!clean.picture) {
      const img = g.getImageData(x, y, pw, sh)
      for (let j = 0, i = 0; j < sh; j++) for (let k = 0; k < pw; k++, i += 4) img.data[i] = img.data[i + 1] = img.data[i + 2] = clean.px[(y + j) * w + x + k] ? 0 : 255
      g.putImageData(img, x, y)
    }
    pg.drawImage(c, x, y, pw, sh, 0, 0, 600, 372)
    out.after = await p.convertToBlob({ type: 'image/png' })
  }
  bitmap.close()
  return [out, [out.data.buffer, ...out.pbm ? [out.pbm.buffer] : []] as Transferable[]]
}

const post = postMessage as (m: unknown, t?: Transferable[]) => void
onmessage = (e: MessageEvent<PageJob>) => { work(e.data).then(([r, t]) => post(r, t), err => post({ id: e.data.id, error: String(err) })) }
