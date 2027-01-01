import { zlibSync } from 'fflate'

export interface Word { text: string; x0: number; x1: number }
/** Yerler sayfa noktası cinsinden ve sol alttan ölçülür. */
export interface TextLine { y: number; size: number; words: Word[] }
export interface OutPage { width: number; height: number; kind: 'g4' | 'jpeg'; iw: number; ih: number; data: Uint8Array; lines: TextLine[] }
export interface Outline { title: string; page: number; items: Outline[] }

const num = (v: number) => String(Math.round(v * 100) / 100)
const hex = (s: string) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('')
const str = (s: string) => `<FEFF${hex(s)}>`

/** Görünmez yazı: harf genişliği yarım punto sayılır, kelime resimdeki yerine yatayda sığdırılır. */
function textOps(lines: TextLine[]): string {
  const out: string[] = []
  for (const l of lines) l.words.forEach((w, i) => {
    const next = l.words[i + 1], text = next ? w.text + ' ' : w.text, width = (next ? next.x0 : w.x1) - w.x0
    if (!w.text || width <= 0) return
    out.push(`/F ${num(l.size)} Tf ${num(width / (text.length * l.size * .5) * 100)} Tz 1 0 0 1 ${num(w.x0)} ${num(l.y)} Tm <${hex(text)}> Tj`)
  })
  return out.length ? `BT 3 Tr\n${out.join('\n')}\nET` : ''
}

const CMAP = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap end end'

/** Sayfalar tek tek eklenir; büyük kitapta bellek dolmasın diye parçalar Blob olarak tutulur. */
export class PdfWriter {
  private parts: BlobPart[] = []
  private size = 0
  private at: number[] = []
  private pages: (number | undefined)[] = []
  private count = 5 // 1 katalog, 2 sayfalar, 3 bilgi, 4 yazı tipi, 5 harf tablosu

  constructor() { this.raw('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n') }

  private raw(d: string | Uint8Array) {
    const b = typeof d === 'string' ? Uint8Array.from(d, c => c.charCodeAt(0)) : d
    this.parts.push(new Blob([b as BlobPart])); this.size += b.length
  }
  private obj(n: number, dict: string, stream?: Uint8Array) {
    this.at[n] = this.size
    this.raw(`${n} 0 obj\n${stream ? `<<${dict}/Length ${stream.length}>>\nstream\n` : dict + '\nendobj\n'}`)
    if (stream) { this.raw(stream); this.raw('\nendstream\nendobj\n') }
  }

  /** i: kitaptaki sırası; sayfalar karışık sırayla eklenebilir. */
  add(i: number, p: OutPage) {
    const page = ++this.count, body = ++this.count, img = ++this.count
    const filter = p.kind === 'g4' ? `/ColorSpace/DeviceGray/BitsPerComponent 1/Filter/CCITTFaxDecode/DecodeParms<</K -1/Columns ${p.iw}/Rows ${p.ih}>>` : '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode'
    this.obj(img, `/Type/XObject/Subtype/Image/Width ${p.iw}/Height ${p.ih}${filter}`, p.data)
    this.obj(body, '/Filter/FlateDecode', zlibSync(new TextEncoder().encode(`q ${num(p.width)} 0 0 ${num(p.height)} 0 0 cm /I Do Q\n${textOps(p.lines)}`)))
    this.obj(page, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${num(p.width)} ${num(p.height)}]/Contents ${body} 0 R/Resources<</XObject<</I ${img} 0 R>>/Font<</F 4 0 R>>>>>>`)
    this.pages[i] = page
  }

  private outline(items: Outline[], parent: number): { first: number; last: number } {
    const ids = items.map(() => ++this.count)
    items.forEach((it, i) => {
      const kids = it.items.length ? this.outline(it.items, ids[i]) : null, page = this.pages[it.page]
      this.obj(ids[i], `<</Title ${str(it.title)}/Parent ${parent} 0 R${page ? `/Dest[${page} 0 R/Fit]` : ''}${i ? `/Prev ${ids[i - 1]} 0 R` : ''}${ids[i + 1] ? `/Next ${ids[i + 1]} 0 R` : ''}${kids ? `/First ${kids.first} 0 R/Last ${kids.last} 0 R/Count -${it.items.length}` : ''}>>`)
    })
    return { first: ids[0], last: ids[ids.length - 1] }
  }

  finish(info: { title: string; author: string }, toc: Outline[] = []): Blob {
    let outlines = ''
    if (toc.length) {
      const root = ++this.count, { first, last } = this.outline(toc, root)
      this.obj(root, `<</Type/Outlines/First ${first} 0 R/Last ${last} 0 R/Count ${toc.length}>>`)
      outlines = `/Outlines ${root} 0 R`
    }
    const kids = this.pages.filter(p => p)
    this.obj(1, `<</Type/Catalog/Pages 2 0 R${outlines}>>`)
    this.obj(2, `<</Type/Pages/Count ${kids.length}/Kids[${kids.map(k => `${k} 0 R`).join(' ')}]>>`)
    this.obj(3, `<</Title ${str(info.title)}/Author ${str(info.author)}>>`)
    this.obj(4, '<</Type/Font/Subtype/Type0/BaseFont/Gorunmez/Encoding/Identity-H/ToUnicode 5 0 R/DescendantFonts[<</Type/Font/Subtype/CIDFontType2/BaseFont/Gorunmez/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/DW 500/CIDToGIDMap/Identity/FontDescriptor<</Type/FontDescriptor/FontName/Gorunmez/Flags 4/FontBBox[0 -200 500 800]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>>>]>>')
    this.obj(5, '', new TextEncoder().encode(CMAP))
    const start = this.size
    this.raw(`xref\n0 ${this.count + 1}\n0000000000 65535 f \n${Array.from({ length: this.count }, (_, i) => `${String(this.at[i + 1]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${this.count + 1}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${start}\n%%EOF\n`)
    return new Blob(this.parts, { type: 'application/pdf' })
  }
}
