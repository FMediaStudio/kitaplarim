const SVG = 'http://www.w3.org/2000/svg', XHTML = 'http://www.w3.org/1999/xhtml'
const HOLLOW = 'script,iframe,frame,embed,portal,applet'   // içeriğiyle birlikte boşaltılır
const UNWRAP = 'form,object'                               // içindeki metin korunur
const HEAD = 'base,meta[http-equiv],link'

/**
 * Kitap sayfasındaki komut, gömülü sayfa ve dış bağlantı açan öğeleri etkisizleştirir.
 * Öğeler silinmez, zararsız olanla değiştirilir: böylece altı çizilen yerlerin adresi (CFI) kaymaz.
 */
export function sanitize(doc: Document): void {
  const swap = (el: Element, keep: boolean) => {
    const svg = el.namespaceURI === SVG
    const n = doc.createElementNS(svg ? SVG : XHTML, svg ? 'g' : el.closest('head') ? 'meta' : keep ? 'div' : 'span')
    if (el.id) n.id = el.id
    if (keep) n.append(...el.childNodes)
    el.replaceWith(n)
  }
  for (const el of doc.querySelectorAll(HOLLOW)) if (el !== doc.documentElement) swap(el, false)
  for (const el of [...doc.querySelectorAll(UNWRAP)].reverse()) if (el !== doc.documentElement) swap(el, true)
  for (const el of doc.querySelectorAll(HEAD)) {
    // Yalnızca stil dosyası kalır; "prerender" gibi türler dışarıya istek gönderebiliyor.
    const rel = (el.getAttribute('rel') ?? '').toLowerCase().split(/\s+/)
    if (el.localName.toLowerCase() === 'link' && rel.includes('stylesheet') && !rel.includes('alternate')) el.setAttribute('rel', 'stylesheet')
    else swap(el, false)
  }
  // Güvenlik kuralı (CSP) bunları zaten durdurur; kural bir gün gevşese bile kitap komut çalıştıramasın.
  for (const el of doc.querySelectorAll('*')) for (const a of [...el.attributes]) {
    const v = a.value.replace(/[\0-\x20]+/g, '')
    if (/^on/i.test(a.localName) || a.localName === 'srcdoc' || a.localName === 'ping' || /^(javascript|vbscript):/i.test(v)) el.removeAttributeNode(a)
  }
}

/** Bölümü okur, temizler ve yerine konacak yeni adresi verir. */
export async function cleanUrl(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob()
  const text = await blob.text()
  let type = /svg/.test(blob.type) ? 'image/svg+xml' : /xhtml|xml/.test(blob.type) ? 'application/xhtml+xml' : 'text/html'
  let doc = new DOMParser().parseFromString(text, type as DOMParserSupportedType)
  if (type !== 'text/html' && doc.querySelector('parsererror')) { type = 'text/html'; doc = new DOMParser().parseFromString(text, type as DOMParserSupportedType) }
  sanitize(doc)
  const out = type === 'text/html' ? `<!DOCTYPE html>${doc.documentElement.outerHTML}` : new XMLSerializer().serializeToString(doc)
  return URL.createObjectURL(new Blob([out], { type }))
}
