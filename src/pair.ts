import qrcode from 'qrcode-generator'

export const parseRepo = (s: string) => {
  const m = s.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '').match(/^([\w.-]+)\/([\w.-]+)$/)
  return m ? `${m[1]}/${m[2]}` : null
}

/*
 * Kare kod erişim anahtarını taşır. Bilerek bir bağlantı değildir: telefonun kendi kamerasıyla okutulursa
 * hiçbir adres açılmaz, anahtar tarayıcı geçmişine düşmez. Yalnızca uygulamanın içinden okutulur.
 */
const HEAD = 'KITAPLARIM1:'
export interface Pair { repo: string; token: string }

export const pairText = (p: Pair) => HEAD + JSON.stringify([p.repo, p.token])
export function readPair(text: string): Pair | null {
  if (!text.startsWith(HEAD) || text.length > 1000) return null
  try {
    const v = JSON.parse(text.slice(HEAD.length))
    if (!Array.isArray(v) || typeof v[0] !== 'string' || typeof v[1] !== 'string') return null
    const repo = parseRepo(v[0])
    return repo && /^[\w-]{4,400}$/.test(v[1]) ? { repo, token: v[1] } : null
  } catch { return null }
}

/** Kodun kareleri: tek bir SVG yolu ve kenar uzunluğu. */
export function qrPath(text: string): { d: string; size: number } {
  const q = qrcode(0, 'M')
  q.addData(text, 'Byte')
  q.make()
  const size = q.getModuleCount()
  let d = ''
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`
  return { d, size }
}

interface Detector { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> }
type DetectorClass = { new(o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> }
const Detect = () => (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector

export async function canScan() {
  try { return !!navigator.mediaDevices?.getUserMedia && !!(await Detect()?.getSupportedFormats())?.includes('qr_code') } catch { return false }
}
export const detector = () => new (Detect()!)({ formats: ['qr_code'] })
