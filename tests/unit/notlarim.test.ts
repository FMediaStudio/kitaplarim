import { expect, it, vi } from 'vitest'
vi.mock('../../src/db', () => ({}))
vi.mock('../../src/sync', () => ({}))
import { groupNotes } from '../../src/NotesPage'
import type { Book, Mark } from '../../src/types'

const book = (id: string, title: string, deleted = false) => ({ id, title, author: 'Yazar', deleted }) as Book
const mark = (bookId: string, text: string, createdAt: number, more: Partial<Mark> = {}) => ({ id: text, bookId, kind: 'line', text, note: '', fraction: createdAt / 100, createdAt, ...more }) as Mark

it('notlar kitaba göre toplanır; silinenler ve notsuz yer imleri görünmez; Türkçe harfle aranır', () => {
  const books = [book('a', 'Ilık Su'), book('b', 'İnce Memed'), book('c', 'Silinen', true), book('d', 'Notsuz')]
  const marks = [mark('a', 'iki', 20), mark('a', 'bir', 10), mark('b', 'IŞIK', 30), mark('b', 'silik', 90, { deleted: true }), mark('c', 'x', 99),
    mark('a', '', 95, { kind: 'bookmark' }), mark('b', '', 5, { kind: 'bookmark', note: 'Buraya dön', id: 'yer' })]
  const show = (q?: string) => groupNotes(books, marks, q).map(g => [g.book.id, ...g.marks.map(m => m.id)])
  expect(show()).toEqual([['b', 'yer', 'IŞIK'], ['a', 'bir', 'iki']])
  expect(show('ışık')).toEqual([['b', 'IŞIK']])
  expect(show('ince dön')).toEqual([['b', 'yer']])
  expect(show('ilık')).toEqual([])
})
