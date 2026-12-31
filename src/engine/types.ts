import type { Mark, SearchHit, Settings, TocItem } from '../types'
import type { Sentence } from '../sentences'

export interface Location { loc: string; fraction: number; label: string; page?: string }
export interface Selected { loc: string; text: string; label: string; fraction: number }

export interface EngineEvents {
  onLocation(l: Location): void
  onSelect(s: Selected | null): void
  onMark(loc: string): void
  onTap(zone: 'sol' | 'orta' | 'sag'): void
  onKey(e: KeyboardEvent): void
}

export interface Engine {
  kind: 'metin' | 'pdf'
  lang: string
  toc: TocItem[]
  start(loc: string | null): Promise<void>
  goTo(target: string): Promise<void>
  goToFraction(f: number): Promise<void>
  next(): void
  prev(): void
  apply(s: Settings): void
  setMarks(m: Mark[]): void
  clearSelection(): void
  search(q: string, signal: AbortSignal): AsyncGenerator<SearchHit>
  clearSearch(): void
  /** Görünen yerden (ya da verilen seçimden) başlayan cümleler. */
  sentences(fromLoc?: string): Promise<{ list: Sentence[]; from: number }>
  moreSentences(): Promise<Sentence[] | null>
  highlight(r: Range | null): void
  destroy(): void
}

export const markColors: Record<Mark['color'], string> = { altin: '#ecc983', mavi: '#a5cbf3', pembe: '#f4afc0' }
const markDark: Record<Mark['color'], string> = { altin: '#94741f', mavi: '#2d6198', pembe: '#94435a' }
export const markColor = (c: Mark['color'], t: Settings['theme']) => (themes[t].dark ? markDark : markColors)[c]
export const themes: Record<Settings['theme'], { bg: string; ink: string; dark: boolean; spoken: string }> = {
  beyaz: { bg: '#ffffff', ink: '#192536', dark: false, spoken: '#cddcf2' },
  sepya: { bg: '#f3e7cf', ink: '#3b2b17', dark: false, spoken: '#dccda9' },
  gri: { bg: '#3c434d', ink: '#eef1f5', dark: true, spoken: '#56749f' },
  gece: { bg: '#000000', ink: '#c3c9d2', dark: true, spoken: '#2c4670' },
}

export async function openEngine(host: HTMLElement, file: File, ev: EngineEvents, s: Settings, tagged: string): Promise<Engine> {
  if (file.name.endsWith('.pdf')) return (await import('./pdf')).openPdf(host, file, ev, s, tagged)
  return (await import('./epub')).openEpub(host, file, ev, s, tagged)
}
