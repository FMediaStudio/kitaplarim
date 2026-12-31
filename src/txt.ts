import { strToU8, zipSync } from 'fflate'

export function decodeText(buf: Uint8Array): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf)
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { return new TextDecoder('windows-1254').decode(buf) }
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
const HEADING = /^(?:(?:\d+\.?|[IVXLC]+\.?|birinci|ikinci|üçüncü|dördüncü|beşinci|altıncı|yedinci|sekizinci|dokuzuncu|onuncu)\s+)?(?:bölüm|kısım|chapter)(?!\p{L}).{0,50}$|^[IVXLC]{1,6}\.?$/iu
const isHeading = (p: string) => p.length < 70 && HEADING.test(p.toLocaleLowerCase('tr')) || /^[IVXLC]{1,6}\.?$/.test(p)

export function splitText(text: string): { title: string; paras: string[] }[] {
  // Boşluk yığınları önce teke indirilir; yoksa aşağıdaki desenler dev dosyada kilitlenir.
  const clean = text.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n')
  // Boş satırla ayrılmışsa paragraf odur; değilse her satır bir paragraftır.
  const paras = ((clean.match(/\n\s*\n/g)?.length ?? 0) > clean.split('\n').length / 12 ? clean.split(/\n\s*\n/) : clean.split('\n'))
    .map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)
  const out: { title: string; paras: string[] }[] = []
  let size = 0
  for (const p of paras) {
    const head = isHeading(p)
    if (head || !out.length || size > 60_000) { out.push({ title: head ? p : '', paras: [] }); size = 0 }
    if (!head) { out[out.length - 1].paras.push(p); size += p.length }
  }
  return out
}

/**
 * Düz metni EPUB'a çevirir; böylece işaretleme, arama ve sesli okuma aynı yoldan çalışır.
 * Çıktı yalnızca metne bağlıdır: aynı dosyayı ekleyen iki cihazda birebir aynı kitap oluşur.
 */
export function textToEpub(text: string): Blob {
  const title = 'Metin'
  const parts = splitText(text)
  const name = (i: number) => parts[i].title || (parts.length > 1 ? `${i + 1}. kısım` : title)
  const page = (i: number) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="tr" xml:lang="tr"><head><title>${esc(name(i))}</title></head><body>${parts[i].title ? `<h2>${esc(parts[i].title)}</h2>` : ''}${parts[i].paras.map(p => `<p>${esc(p)}</p>`).join('')}</body></html>`
  const files: Record<string, Uint8Array> = {
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="kitap.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'kitap.opf': strToU8(`<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${esc(title)}</dc:identifier><dc:title>${esc(title)}</dc:title><dc:language>tr</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${parts.map((_, i) => `<item id="b${i}" href="b${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${parts.map((_, i) => `<itemref idref="b${i}"/>`).join('')}</spine></package>`),
    'nav.xhtml': strToU8(`<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>İçindekiler</title></head><body><nav epub:type="toc"><ol>${parts.map((_, i) => `<li><a href="b${i}.xhtml">${esc(name(i))}</a></li>`).join('')}</ol></nav></body></html>`),
  }
  parts.forEach((_, i) => { files[`b${i}.xhtml`] = strToU8(page(i)) })
  return new Blob([zipSync(files, { mtime: new Date(2000, 0, 1) }) as BlobPart], { type: 'application/epub+zip' })
}
