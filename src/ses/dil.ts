/** Yazıyı doğal seslerin okuyabildiği harflere çevirir. Kurallar: EMA Lightning ve okur-tts (Apache-2.0). */
const ISARET: Record<string, string> = { '’': "'", '‘': "'", 'ʼ': "'", '´': "'", '`': "'", '“': '"', '”': '"', '„': '"', '«': '"', '»': '"', '–': '-', '—': '-', '−': '-', '…': '...' }
const GIZLI = /[\x00-\x1f\x7f-\x9f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

export const kucuk = (s: string) => s.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase()
export const arindir = (s: string) => s.normalize('NFC').replace(GIZLI, c => c === '\u00ad' || c === '\u200b' ? '' : ' ')

export function harfler(text: string, abece: Set<string>): string {
  let out = ''
  for (const ham of kucuk([...text].map(c => ISARET[c] ?? c).join(''))) {
    const c = abece.has(ham) ? ham : ham.normalize('NFKD').replace(/\p{M}/gu, '')
    out += c && [...c].every(x => abece.has(x)) ? c : ' '
  }
  out = out.replace(/\s+/g, ' ').trim()
  // Modeller cümlenin bittiğini noktalamadan anlıyor.
  return !/\p{L}/u.test(out) ? '' : /[.!?]["')]*$/.test(out) ? out : out.replace(/[,;:\- ]+$/, '') + '.'
}

/* Sıra sayıları: "3. kat" → "üçüncü kat", "XIX. yüzyıl" → "on dokuzuncu yüzyıl". */
const BIR = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'], ON = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan']
const INCI: Record<string, string> = { bir: 'birinci', iki: 'ikinci', üç: 'üçüncü', dört: 'dördüncü', beş: 'beşinci', altı: 'altıncı', yedi: 'yedinci', sekiz: 'sekizinci', dokuz: 'dokuzuncu', on: 'onuncu', yirmi: 'yirminci', otuz: 'otuzuncu', kırk: 'kırkıncı', elli: 'ellinci', altmış: 'altmışıncı', yetmiş: 'yetmişinci', seksen: 'sekseninci', doksan: 'doksanıncı', yüz: 'yüzüncü', bin: 'bininci' }
function sira(n: number) {
  const b = Math.floor(n / 1000), y = Math.floor(n / 100) % 10
  const s = [b > 1 && BIR[b], b && 'bin', y > 1 && BIR[y], y && 'yüz', ON[Math.floor(n / 10) % 10], BIR[n % 10]].filter(Boolean) as string[]
  return [...s.slice(0, -1), INCI[s[s.length - 1]]].join(' ')
}
const ROMEN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 }
const romen = (s: string) => [...s].reduce((t, c, i) => t + (ROMEN[c] < (ROMEN[s[i + 1]] ?? 0) ? -1 : 1) * ROMEN[c], 0)
const KISA: [RegExp, string][] = [[/(?<!\p{L})bkz\./giu, 'bakınız'], [/(?<!\p{L})s\.\s*(?=\d)/gu, 'sayfa '], [/(?<!\p{L})yy\./gu, 'yüzyıl']]
export function siralar(text: string): string {
  for (const [a, b] of KISA) text = text.replace(a, b)
  return text
    .replace(/(?<![\d.,:])(\d{1,4})\.(?=\s+(?:\p{L}|\d+\.))/gu, (m, n) => +n ? sira(+n) : m)
    .replace(/(?<![\p{L}\d.])(X{0,3}(?:IX|IV|V?I{0,3}))\.(?=\s+\p{L})/gu, (m, r) => r ? sira(romen(r)) : m)
}

/* Gündelik yazıda düşen şapkalar geri konur: "hala" → "hâlâ", "rüzgar" → "rüzgâr". */
const KOK: [string, string][] = [['alaka', 'alâka'], ['dükkan', 'dükkân'], ['hikaye', 'hikâye'], ['kağıt', 'kâğıt'], ['kağıd', 'kâğıd'], ['rüzgar', 'rüzgâr'], ['imkan', 'imkân'], ['kase', 'kâse'], ['katip', 'kâtip'], ['kafi', 'kâfi'], ['kainat', 'kâinat'], ['kabus', 'kâbus'], ['kahya', 'kâhya'], ['tezgah', 'tezgâh'], ['dergah', 'dergâh'], ['nikah', 'nikâh'], ['yegane', 'yegâne'], ['mekan', 'mekân']]
const BASKA = ['mekani', 'kaset', 'kafile', 'kafiye']
const KAR = /^kar(ı|ın|ını|ına|ında|ından|lı|lılık|lılığı|sız|dan|da|a|lar|ları|ların)?$/
const KAZANC = /^(şirket|net|brüt|zarar|marj|pay|satış|ciro|gelir|vergi|hisse|yatırım|milyon|milyar|lira|dolar|avro|euro|yüzde|faaliyet|bilanço|elde|amaç|ticar|ekonomi|banka|kazanç|çeyrek|dönem)/
const KIS = /^(yağ|beyaz|soğuk|kış|buz|tipi|dağ|kalınlı|santim|fırtına|lapa|erim|erid|kayak|örtü)/
const AKRABA = new Set(['kızı', 'oğlu', 'teyze', 'amca', 'dayı', 'yenge', 'enişte', 'kuzen', 'anneanne', 'babaanne'])

export function sapka(text: string): string {
  const soz = text.match(/\p{L}+/gu) ?? []
  let i = -1
  return text.replace(/\p{L}+/gu, w => {
    i++
    if (/[âîû]/.test(w)) return w
    if (w === 'hala') return [i - 2, i - 1, i + 1].some(j => AKRABA.has(soz[j])) ? w : 'hâlâ'
    if (KAR.test(w)) {
      const cevre = [...soz.slice(Math.max(0, i - 4), i), ...soz.slice(i + 1, i + 5)]
      return cevre.filter(x => KAZANC.test(x)).length > cevre.filter(x => KIS.test(x)).length ? 'kâ' + w.slice(2) : w
    }
    if (BASKA.some(b => w.startsWith(b))) return w
    const k = KOK.find(([a]) => w.startsWith(a))
    return k ? k[1] + w.slice(k[0].length) : w
  })
}

/** Her harfin hangi sözcükte olduğu ve o sözcüğün ilk harfi; boşluk önceki sözcüğe aittir. */
export function sozcukler(text: string) {
  const bas: number[] = []
  for (let i = 0; i < text.length; i++) if (text[i] !== ' ' && (!i || text[i - 1] === ' ')) bas.push(i)
  const sinir = [0, ...bas.slice(1), text.length], cw: number[] = [], ilk: number[] = []
  for (let w = 0; w + 1 < sinir.length; w++) for (let i = sinir[w]; i < sinir[w + 1]; i++) { cw.push(w); ilk.push(sinir[w]) }
  return { cw, ilk, n: sinir.length - 1 }
}

/** Harf sürelerinden ses karelerini kurar. fw: karenin sözcüğü, fp: sözcüğün içindeki yeri (0-1). */
export function kareler(cw: number[], n: number, sure: Float32Array) {
  const top = new Float64Array(n)
  cw.forEach((w, i) => { top[w] += sure[i] })
  const say = Array.from(top, t => Math.min(250, Math.max(1, Math.round(t))))
  const T = Math.min(3000, say.reduce((a, b) => a + b, 0)), fw = new Int32Array(T), fp = new Float32Array(T)
  for (let w = 0, f = 0; w < n; w++) for (let j = 0; j < say[w] && f < T; j++, f++) { fw[f] = w; fp[f] = j / say[w] }
  return { T, fw, fp }
}

/** EMA'nın istediği yer bilgisi: harflerin ve karelerin metindeki konumu, harf cinsinden. */
export function konumlar(cw: number[], ilk: number[], n: number, sure: Float32Array, fw: Int32Array, fp: Float32Array) {
  const L = cw.length, c = Float32Array.from(sure, x => Math.max(x, 1e-4)), once = new Float32Array(L), top = new Float32Array(n), boy = new Float32Array(n), kay = new Float32Array(n)
  for (let i = 0, a = 0; i < L; i++) { once[i] = a; a += c[i]; top[cw[i]] += c[i]; boy[cw[i]]++ }
  for (let w = 1; w < n; w++) kay[w] = kay[w - 1] + boy[w - 1]
  const cg = Float32Array.from(cw, (w, i) => kay[w] + Math.min(1, Math.max(0, (once[i] + .5 * c[i] - once[ilk[i]]) / top[w])) * boy[w])
  const fg = Float32Array.from(fw, (w, f) => kay[w] + fp[f] * boy[w])
  return { cg, fg }
}

/** Aynı cümle her seferinde aynı okunsun diye tohumlu rastgele sayılar (mulberry32 + Box-Muller). */
export function gurultu(n: number, a = 0) {
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const out = new Float32Array(n)
  for (let i = 0; i < n; i += 2) { const r = Math.sqrt(-2 * Math.log(1 - u())), q = 2 * Math.PI * u(); out[i] = r * Math.cos(q); if (i + 1 < n) out[i + 1] = r * Math.sin(q) }
  return out
}
