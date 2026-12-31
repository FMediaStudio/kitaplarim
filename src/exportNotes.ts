import type { Book, Mark } from './types'

// Kitap adı ve bölüm başlığı kitaptan gelir; dışarıdan resim çağıran bir yazıya dönüşmesin.
const safe = (s: string) => s.replace(/!\[/g, '!\\[').replace(/</g, '&lt;')

export function notesToMarkdown(book: Pick<Book, 'title' | 'author'>, marks: Mark[]): string {
  const out = [`# ${safe(book.title)}`, '']
  if (book.author) out.push(safe(book.author), '')
  let label = ''
  for (const m of [...marks].filter(m => !m.deleted).sort((a, b) => a.fraction - b.fraction)) {
    if (m.label && m.label !== label) { label = m.label; out.push(`## ${safe(label)}`, '') }
    const where = `%${Math.round(m.fraction * 100)}`
    if (m.kind === 'bookmark') out.push(`- Yer imi, ${where}${m.text ? `: ${m.text}` : ''}`, '')
    else out.push(...m.text.split(/\n+/).map(l => `> ${safe(l)}`), '')
    if (m.note) out.push(m.note, '')
    if (m.kind === 'line') out.push(where, '')
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}

export const safeName = (s: string) => s.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 80) || 'notlar'

export async function shareNotes(book: Book, marks: Mark[]) {
  const file = new File([notesToMarkdown(book, marks)], `${safeName(book.title)} notları.md`, { type: 'text/markdown' })
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return } catch (e) { if ((e as Error).name === 'AbortError') return }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
