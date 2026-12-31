import jsQR from 'jsqr'
import { expect, it } from 'vitest'
import { pairText, qrPath, readPair } from '../../src/pair'

const token = 'github_pat_' + 'aB3_'.repeat(21)
it('üretilen kare kod okununca aynı depo ve anahtar çıkar', () => {
  const { d, size } = qrPath(pairText({ repo: 'biri/kitaplarim-veri', token })), k = 4, w = (size + 8) * k
  const px = new Uint8ClampedArray(w * w * 4).fill(255)
  for (const [, x, y] of d.matchAll(/M(\d+) (\d+)h/g)) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) { const i = (((+y + 4) * k + a) * w + (+x + 4) * k + b) * 4; px[i] = px[i + 1] = px[i + 2] = 0 }
  expect(readPair(jsQR(px, w, w)!.data)).toEqual({ repo: 'biri/kitaplarim-veri', token })
})
it('başka kodlar ve bozuk içerik kabul edilmez', () => {
  for (const s of ['', 'https://ornek.com', 'KITAPLARIM1:', 'KITAPLARIM1:{}', 'KITAPLARIM1:["a/b"]', 'KITAPLARIM1:["ab","' + token + '"]', 'KITAPLARIM1:["a/b","k ı"]', 'KITAPLARIM1:["a/b","x y\\n' + token + '"]', 'KITAPLARIM1:["a/b","' + 'x'.repeat(2000) + '"]']) expect(readPair(s)).toBeNull()
})
