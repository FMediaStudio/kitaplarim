/* eslint-disable @typescript-eslint/no-explicit-any */
// foliate-js derlenmeden, olduğu gibi public/ altından yüklenir.
const url = (p: string) => new URL(p, document.baseURI).href
export const loadFoliate = (): Promise<any> => import(/* @vite-ignore */ url('foliate/view.js'))
export const loadOverlayer = (): Promise<any> => import(/* @vite-ignore */ url('foliate/overlayer.js'))

let pdf: Promise<any> | undefined
export const loadPdfjs = () => pdf ??= import(/* @vite-ignore */ url('pdfjs/pdf.min.mjs')).then(m => {
  m.GlobalWorkerOptions.workerSrc = url('pdfjs/pdf.worker.min.mjs')
  return m
})
export const pdfOptions = () => ({
  cMapUrl: url('pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: url('pdfjs/standard_fonts/'),
  wasmUrl: url('pdfjs/wasm/'), isEvalSupported: false,
})

/** Başlık ve yazar düz metin, dil haritası ya da nesne olabilir. */
export function plain(x: any): string {
  if (!x) return ''
  if (typeof x === 'string') return x.trim()
  if (Array.isArray(x)) return x.map(plain).filter(Boolean).join(', ')
  if (typeof x === 'object') return 'name' in x ? plain(x.name) : plain(x.tr ?? Object.values(x)[0])
  return String(x)
}
