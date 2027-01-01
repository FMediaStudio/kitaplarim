export type Format = 'epub' | 'pdf' | 'mobi' | 'azw3' | 'fb2'

/** Hangi cihazın kaçıncı değişikliği görüldü (bkz. merge.ts). */
export type Seen = Record<string, number>

export interface Book {
  id: string
  title: string
  author: string
  format: Format
  size: number
  lang: string
  addedAt: number
  updatedAt: number
  deleted?: boolean
  seen?: Seen
}

export interface Position {
  bookId: string
  loc: string
  fraction: number
  label: string
  at: number
  /** Bu yere kadar okunan cihaz. */
  by: string
  seen: Seen
}

export interface RemotePosition extends Omit<Position, 'bookId'> { device: string }

export type MarkColor = 'altin' | 'mavi' | 'pembe'

export interface Mark {
  id: string
  bookId: string
  kind: 'line' | 'bookmark'
  loc: string
  text: string
  note: string
  color: MarkColor
  label: string
  fraction: number
  createdAt: number
  updatedAt: number
  deleted?: boolean
  seen?: Seen
}

export type Theme = 'beyaz' | 'sepya' | 'gri' | 'gece'
export type Font = 'atkinson' | 'literata' | 'kitap'

export interface Settings {
  theme: Theme
  font: Font
  size: number
  line: 'dar' | 'orta' | 'genis'
  flow: 'sayfa' | 'kaydir'
  zoom: number
  /** PDF: özgün sayfa ya da ekrana göre dizilen yazı. */
  pdfView: 'sayfa' | 'metin'
  view: 'liste' | 'kapak'
  rate: number
  voice: string
  notesOpen: boolean
}

export const defaultSettings: Settings = {
  theme: 'beyaz', font: 'atkinson', size: 20, line: 'orta', flow: 'sayfa', zoom: 1, pdfView: 'sayfa',
  view: 'liste', rate: 1, voice: '', notesOpen: true,
}

export interface SyncConfig { repo: string; token: string; deviceId: string; deviceName: string }
export interface TocItem { label: string; href: string; depth: number }
export interface SearchHit { loc: string; pre: string; match: string; post: string; label: string }
