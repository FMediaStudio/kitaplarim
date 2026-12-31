import { expect, it } from 'vitest'
import { markColor, themes } from '../../src/engine/types'
import type { MarkColor, Theme } from '../../src/types'

const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const lum = (c: number[]) => c.map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0)
const contrast = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05) }

it('çizgi ve okunan cümle üstündeki yazı her temada okunur (4,5:1)', () => {
  for (const t of Object.keys(themes) as Theme[]) {
    const { bg, ink, dark, spoken } = themes[t]
    for (const c of [spoken, ...(['altin', 'mavi', 'pembe'] as MarkColor[]).map(m => markColor(m, t))]) {
      const mix = rgb(c).map((v, i) => dark ? Math.max(v, rgb(bg)[i]) : v * rgb(bg)[i] / 255)
      expect(contrast(rgb(ink), mix), `${t} ${c}`).toBeGreaterThanOrEqual(4.5)
    }
  }
})
