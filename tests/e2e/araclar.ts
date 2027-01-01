import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, type BrowserContext, type Frame, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

const para = (b: number, i: number) => `Bölüm ${b} paragraf ${i} burada başlar. Işığın değdiği yaşlı ağaç, sıcak bir öğleden sonra ıssızdı. Köpek gölgede uyuyor, çocuklar uzaktan bağırıyordu. Hiç kimse şaşırmadı.`

export function epub({ title = 'Issız Ağaç', chapters = 5, paras = 30, extra = '', files = {} as Record<string, string> } = {}): Buffer {
  const n = Array.from({ length: chapters }, (_, i) => i + 1)
  const x = (body: string) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title></head><body>${body}</body></html>`
  const f: Record<string, string> = {
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="o.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'o.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${title}</dc:identifier><dc:title>${title}</dc:title><dc:creator>Deneme Yazarı</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${n.map(i => `<item id="b${i}" href="b${i}.xhtml" media-type="application/xhtml+xml" properties="scripted"/>`).join('')}</manifest><spine>${n.map(i => `<itemref idref="b${i}"/>`).join('')}</spine></package>`,
    'nav.xhtml': x(`<nav epub:type="toc"><ol>${n.map(i => `<li><a href="b${i}.xhtml">Bölüm ${i}</a></li>`).join('')}</ol></nav>`),
    ...files,
  }
  for (const i of n) f[`b${i}.xhtml`] ??= x(`${i === 1 ? extra : ''}<h2>Bölüm ${i}</h2>${Array.from({ length: paras }, (_, k) => `<p>${para(i, k + 1)}</p>`).join('')}`)
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)]))))
}

/** Sıkıştırmasız, en küçük geçerli MOBI (sürüm 6). */
export function mobi(title: string, extra = ''): Buffer {
  const body = Buffer.from(`<html><head></head><body>${extra}${[1, 2, 3].map(b => `<h2>Bölüm ${b}</h2>${Array.from({ length: 20 }, (_, i) => `<p>${para(b, i + 1)}</p>`).join('')}`).join('<mbp:pagebreak/>')}</body></html>`)
  const recs: Buffer[] = []
  for (let i = 0; i < body.length; i += 4096) recs.push(body.subarray(i, i + 4096))
  const rec = (t: number, s: string) => { const d = Buffer.from(s), h = Buffer.alloc(8); h.writeUInt32BE(t, 0); h.writeUInt32BE(d.length + 8, 4); return Buffer.concat([h, d]) }
  const ex = Buffer.concat([rec(100, 'Mobi Yazarı'), rec(503, title)]), eh = Buffer.alloc(12)
  eh.write('EXTH', 0); eh.writeUInt32BE(12 + ex.length, 4); eh.writeUInt32BE(2, 8)
  const h = Buffer.alloc(248), name = Buffer.from(title)
  h.writeUInt16BE(1, 0); h.writeUInt32BE(body.length, 4); h.writeUInt16BE(recs.length, 8); h.writeUInt16BE(4096, 10)
  h.write('MOBI', 16); h.writeUInt32BE(232, 20); h.writeUInt32BE(2, 24); h.writeUInt32BE(65001, 28); h.writeUInt32BE(6, 36)
  h.writeUInt32BE(248 + 12 + ex.length, 84); h.writeUInt32BE(name.length, 88); h.writeUInt32BE(recs.length + 1, 108); h.writeUInt32BE(0x40, 128); h.writeUInt32BE(0xffffffff, 244)
  const all = [Buffer.concat([h, eh, ex, name, Buffer.alloc(4)]), ...recs]
  const head = Buffer.alloc(78 + all.length * 8 + 2)
  head.write('deneme', 0); head.write('BOOKMOBI', 60); head.writeUInt16BE(all.length, 76)
  let at = head.length
  all.forEach((r, i) => { head.writeUInt32BE(at, 78 + i * 8); at += r.length })
  return Buffer.concat([head, ...all])
}

/** 12 sayfalık A5 örnek; her sayfada başlık ve metin var. */
export const pdf = async () => readFileSync('tests/e2e/ornek.pdf')

/** Aynı örnek, istenen boya şişirilmiş. */
export const bigPdf = async (size: number) => {
  const p = await pdf(), at = p.lastIndexOf('startxref'), fill = Buffer.alloc(size - p.length, 'x')
  fill[0] = 37; fill[fill.length - 1] = 10
  return Buffer.concat([p.subarray(0, at), fill, p.subarray(at)])
}

export async function add(page: Page, name: string, buffer: Buffer, title: string | RegExp) {
  await page.getByTestId('dosya').setInputFiles({ name, mimeType: 'application/octet-stream', buffer })
  await expect(page.getByRole('link', { name: title })).toBeVisible({ timeout: 15_000 })
}
export async function open(page: Page, title: string | RegExp) {
  await page.getByRole('link', { name: title }).click()
  await expect(page.locator('.bekle')).toHaveCount(0, { timeout: 15_000 })
  await page.waitForTimeout(900)
}
/** Telefonda kapanmış çubukları klavyeyle geri getirir. */
export async function bars(page: Page) {
  if (page.viewportSize()!.width >= 1000 || await page.locator('.okuma.acik').count()) return
  await page.keyboard.press('Enter')
  await expect(page.locator('.okuma.acik')).toHaveCount(1)
}
/** Bir sayfa ilerler; çubuklar açıksa ilk tuş yalnızca onları kapatır. */
export async function turn(page: Page) {
  if (await page.locator('.okuma.acik').count()) { await page.keyboard.press('ArrowRight'); await expect(page.locator('.okuma.acik')).toHaveCount(0) }
  await page.keyboard.press('ArrowRight')
}
export const bookFrame = (page: Page): Frame => page.frames().filter(f => f !== page.mainFrame()).at(-1)!
export const pos = async (page: Page) => page.evaluate(() => new Promise<any>(ok => {
  const r = indexedDB.open('kitaplarim')
  r.onsuccess = () => { const q = r.result.transaction('positions').objectStore('positions').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result[0]) } }
}))
/** Kitapta görünen ilk uygun cümleyi seçer. */
export async function select(page: Page) {
  const f = bookFrame(page)
  return f.evaluate(() => {
    const w = innerWidth, left = -(frameElement as HTMLElement).getBoundingClientRect().left
    const host = parent.document.querySelector('[data-testid=metin]')!.getBoundingClientRect()
    for (const p of document.querySelectorAll('p')) {
      const r = document.createRange(), t = p.firstChild as Text
      r.setStart(t, 0); r.setEnd(t, t.data.indexOf('.') + 1)
      const b = r.getClientRects()[0]
      if (b.left >= left + host.left && b.right <= left + host.right && b.width > 50 && w) { getSelection()!.removeAllRanges(); getSelection()!.addRange(r); return r.toString() }
    }
    throw new Error('görünen paragraf yok')
  })
}

export const gitSha = (b: Buffer) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex')

export class FakeGitHub {
  files = new Map<string, { sha: string; body: Buffer }>()
  isPrivate = true
  /** Yavaş bağlantı taklidi (ms). */
  delay = 0
  /** Her istek için: sayı verirse o yanıt, 'asili' ise hiç yanıt gelmez. */
  boz: (method: string, key: string) => number | 'asili' | undefined = () => undefined
  log: string[] = []
  async attach(ctx: BrowserContext) {
    await ctx.route('https://api.github.com/**', async route => {
      const req = route.request(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
      const json = (status: number, body: unknown) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) })
      if (this.delay) await new Promise(r => setTimeout(r, this.delay))
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (req.headers().authorization !== 'Bearer deneme') return json(401, {})
      const path = new URL(req.url()).pathname.replace('/repos/ben/veri', '')
      this.log.push(`${req.method()} ${path}`)
      const bozuk = this.boz(req.method(), path)
      if (bozuk === 'asili') return
      if (bozuk) return json(bozuk, {})
      if (path === '') return json(200, { private: this.isPrivate, permissions: { push: true } })
      const key = decodeURIComponent(path.replace('/contents/', ''))
      const f = this.files.get(key)
      if (req.method() === 'GET') {
        if (f) return req.headers().accept.includes('raw') ? route.fulfill({ status: 200, headers, body: f.body }) : json(200, { name: key, sha: f.sha })
        const kids = [...this.files].filter(([k]) => k.startsWith(key + '/'))
        return kids.length ? json(200, kids.map(([k, v]) => ({ name: k.slice(key.length + 1), sha: v.sha }))) : json(404, {})
      }
      const b = JSON.parse(req.postData() ?? '{}')
      if (f && b.sha !== f.sha) return json(409, {})
      if (req.method() === 'DELETE') { this.files.delete(key); return json(200, {}) }
      const body = Buffer.from(b.content, 'base64'), sha = gitSha(body)
      if (body.length > 30e6) return json(422, { message: 'Sorry, the file is too large to be processed.' }) // gerçek GitHub 48 MB'ı reddediyor
      this.files.set(key, { sha, body })
      return json(200, { content: { sha } })
    })
  }
}
export async function connect(page: Page, name: string) {
  await page.goto('/#/esitleme')
  await page.getByLabel('Depo', { exact: true }).fill('ben/veri')
  await page.getByLabel('Erişim anahtarı').fill('deneme')
  await page.getByLabel('Bu cihazın adı').fill(name)
  await page.getByRole('button', { name: 'Eşitlemeyi aç' }).click()
}

/** Gerçek ses yerine her parçayı kısa sürede "okuyan" sahte ses. */
export const fakeVoice = (page: Page, langs = ['tr-TR']) => page.addInitScript((langs: string[]) => {
  const said: string[] = (window as any).said = []
  let timer = 0
  ;(window as any).SpeechSynthesisUtterance = class { voice = null; lang = ''; rate = 1; constructor(public text: string) {} }
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => langs.map(l => ({ name: `Ses ${l}`, lang: l, voiceURI: l, localService: true })),
    cancel() { clearTimeout(timer) },
    speak(u: any) { if (!u.text) return; said.push(u.text); timer = window.setTimeout(() => { u.onstart?.(); timer = window.setTimeout(() => u.onend?.(), 120 / u.rate) }, 10) },
    addEventListener() {}, removeEventListener() {},
  } })
}, langs)
