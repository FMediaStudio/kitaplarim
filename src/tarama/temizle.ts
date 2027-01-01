/** Taranmış sayfanın zeminini beyazlatıp yazıyı siyaha çevirir. Resimli ve renkli sayfayı tanır; o sayfa resim olarak kalır. */
export interface Clean { px: Uint8Array; black: number; picture: boolean }

const median = (v: ArrayLike<number>) => Float32Array.from(v).sort()[v.length >> 1] ?? 0

export function cleanPage(rgba: Uint8ClampedArray, w: number, h: number): Clean {
  const s = Math.max(4, Math.round(Math.min(w, h) / 213)), bw = Math.ceil(w / s), bh = Math.ceil(h / s), n = bw * bh
  const gray = new Uint8Array(w * h)
  let mean = new Float32Array(n)
  const count = new Float32Array(n), chroma = new Float32Array(n)
  for (let y = 0, i = 0, p = 0; y < h; y++) {
    const row = (y / s | 0) * bw
    for (let x = 0; x < w; x++, i++, p += 4) {
      const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2], v = (r * 77 + g * 151 + b * 28) >> 8, k = row + (x / s | 0)
      gray[i] = v; mean[k] += v; count[k]++
      chroma[k] += Math.max(r, g, b) - Math.min(r, g, b)
    }
  }
  for (let k = 0; k < n; k++) { mean[k] /= count[k]; chroma[k] /= count[k] }
  const tone = median(chroma)
  let colored = 0
  for (let k = 0; k < n; k++) if (Math.abs(chroma[k] - tone) > 45) colored++

  // Zemin: çevredeki en açık kutu, sonra yumuşatma.
  const pass = (src: Float32Array, r: number, max: boolean, across: boolean) => {
    const out = new Float32Array(n)
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let a = 0, c = 0
      for (let d = -r; d <= r; d++) {
        const X = across ? x + d : x, Y = across ? y : y + d
        if (X < 0 || Y < 0 || X >= bw || Y >= bh) continue
        const v = src[Y * bw + X]
        a = max ? Math.max(a, v) : a + v; c++
      }
      out[y * bw + x] = max ? a : a / c
    }
    return out
  }
  const plainMean = mean
  for (const across of [true, false]) mean = pass(mean, 4, true, across)
  for (let i = 0; i < 2; i++) for (const across of [true, false]) mean = pass(mean, 5, false, across)

  const px = new Uint8Array(w * h), mid = new Float32Array(n)
  let black = 0
  for (let y = 0, i = 0; y < h; y++) {
    const fy = Math.min(bh - 1, Math.max(0, (y + .5) / s - .5)), y0 = fy | 0, y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0, row = (y / s | 0) * bw
    for (let x = 0; x < w; x++, i++) {
      const fx = Math.min(bw - 1, Math.max(0, (x + .5) / s - .5)), x0 = fx | 0, x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0
      const bg = (mean[y0 * bw + x0] * (1 - tx) + mean[y0 * bw + x1] * tx) * (1 - ty) + (mean[y1 * bw + x0] * (1 - tx) + mean[y1 * bw + x1] * tx) * ty
      const v = gray[i] / Math.max(bg, 1) * 255
      if (v <= 150) { px[i] = 1; black++ }
      if (v > 50 && v < 195) mid[row + (x / s | 0)]++
    }
  }
  let toned = 0
  for (let k = 0; k < n; k++) if (mid[k] > count[k] * .7) toned++
  black /= w * h
  const picture = colored > n * .03 || toned > n * .05 || black > .35 || median(plainMean) < 70
  return { px, black, picture }
}

/** Yazı tanımaya giden 1 bitlik resim (PBM). */
export function toPbm(px: Uint8Array, w: number, h: number): Uint8Array {
  const head = new TextEncoder().encode(`P4\n${w} ${h}\n`), stride = (w + 7) >> 3, out = new Uint8Array(head.length + stride * h)
  out.set(head)
  for (let y = 0, i = 0; y < h; y++) for (let x = 0, at = head.length + y * stride; x < w; x++, i++) if (px[i]) out[at + (x >> 3)] |= 128 >> (x & 7)
  return out
}
