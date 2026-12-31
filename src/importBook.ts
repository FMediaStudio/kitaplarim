/* eslint-disable @typescript-eslint/no-explicit-any */
import { unzipSync } from 'fflate'
import * as db from './db'
import { loadFoliate, loadPdfjs, pdfOptions, plain } from './engine/foliate'
import { decodeText, textToEpub } from './txt'
import type { Book, Format } from './types'

export class ImportError extends Error {}
export const ACCEPT = '.epub,.pdf,.mobi,.azw3,.azw,.fb2,.txt'

const hash = async (b: ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)).slice(0, 8), x => x.toString(16).padStart(2, '0')).join('')
const fromName = (n: string) => n.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim() || 'Adsız kitap'

function isLocked(buf: Uint8Array): boolean {
  try {
    const f = unzipSync(buf, { filter: x => x.name === 'META-INF/encryption.xml' || x.name === 'META-INF/rights.xml' })
    // Yalnızca yazı tipi gizleme kullanan kitaplar kilitli değildir.
    const enc = f['META-INF/encryption.xml'] ? new TextDecoder().decode(f['META-INF/encryption.xml']) : ''
    return 'META-INF/rights.xml' in f || /xmlenc#(aes|kw)|adept/i.test(enc)
  } catch { return false }
}

async function shrink(blob: Blob): Promise<Blob> {
  try {
    const img = await createImageBitmap(blob)
    const w = Math.min(400, img.width), c = document.createElement('canvas')
    c.width = w; c.height = Math.round(img.height * w / img.width)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise(ok => c.toBlob(b => ok(b ?? blob), 'image/jpeg', .82))
  } catch { return blob }
}

async function pdfInfo(buf: ArrayBuffer) {
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)), ...pdfOptions() })
  try {
    const pdf = await task.promise
    const { info } = await pdf.getMetadata().catch(() => ({ info: {} }))
    const page = await pdf.getPage(1), v = page.getViewport({ scale: 400 / page.getViewport({ scale: 1 }).width })
    const c = document.createElement('canvas')
    c.width = v.width; c.height = v.height
    await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise
    const cover = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', .82))
    return { title: plain(info?.Title), author: plain(info?.Author), lang: '', cover }
  } catch (e: any) {
    if (e?.name === 'PasswordException') throw new ImportError('Bu PDF parolayla korunuyor. Parolasını kaldırıp yeniden ekle.')
    throw e
  } finally { task.destroy() }
}

async function bookInfo(file: File) {
  const { makeBook } = await loadFoliate()
  const book = await makeBook(file)
  if (!book.sections?.length) throw new Error('boş')
  const cover = await Promise.resolve(book.getCover?.()).catch(() => null)
  const m = book.metadata ?? {}
  const info = { title: plain(m.title), author: plain(m.author), lang: plain(m.language).split(',')[0], cover: cover instanceof Blob ? cover : null }
  book.destroy?.()
  return info
}

export const fileFor = (b: Book, blob: Blob) => new File([blob], `${b.id}.${b.format}`)

/** Kapağı bu cihazda olmayan (eşitlemeyle gelmiş) kitabın kapağını dosyadan çıkarır. */
export async function ensureCover(b: Book) {
  if (await db.getCover(b.id)) return
  const blob = await db.getFile(b.id)
  if (!blob) return
  const { cover } = b.format === 'pdf' ? await pdfInfo(await blob.arrayBuffer()) : await bookInfo(fileFor(b, blob))
  if (cover) await db.putCover(b.id, await shrink(cover))
}

export async function importFile(input: File): Promise<Book> {
  const ext = input.name.toLowerCase().split('.').pop() ?? ''
  const buf = await input.arrayBuffer(), bytes = new Uint8Array(buf)
  if (!bytes.length) throw new ImportError(`"${input.name}" boş bir dosya.`)
  const id = await hash(buf)
  const pdfHead = String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-'
  const format = (pdfHead ? 'pdf' : ext === 'txt' ? 'epub' : ext === 'azw' ? 'mobi' : ext) as Format
  if (!['epub', 'pdf', 'mobi', 'azw3', 'fb2'].includes(format)) throw new ImportError(`"${input.name}" açılamıyor. EPUB, PDF, MOBI, AZW3, FB2 veya TXT dosyası seç.`)

  const old = await db.getBook(id)
  if (old && !old.deleted && await db.getFile(id)) return old
  if (format === 'epub' && ext !== 'txt' && isLocked(bytes)) throw new ImportError(`"${input.name}" kopya korumalı (DRM). Bu kitap yalnızca satın alındığı uygulamada açılır.`)

  const file = new File([ext === 'txt' ? textToEpub(decodeText(bytes), fromName(input.name)) : buf], `${id}.${format}`)
  let info
  try { info = format === 'pdf' ? await pdfInfo(buf) : await bookInfo(file) } catch (e) {
    if (e instanceof ImportError) throw e
    console.warn(e)
    throw new ImportError(`"${input.name}" okunamadı. Dosya bozuk ya da kopya korumalı olabilir.`)
  }
  const now = Date.now()
  const book: Book = {
    id, format, size: file.size, lang: info.lang, addedAt: old?.addedAt ?? now, updatedAt: now,
    title: info.title && !/^(untitled|microsoft word)/i.test(info.title) ? info.title : fromName(input.name), author: info.author,
  }
  await db.putFile(id, file.slice(0, file.size))
  if (info.cover) await db.putCover(id, await shrink(info.cover))
  await db.putBook(book)
  navigator.storage?.persist?.().catch(() => {})
  return book
}
