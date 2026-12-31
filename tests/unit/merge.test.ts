import { describe, expect, it } from 'vitest'
import { decide, mergeNewest, parsePositions, parseRecord } from '../../src/merge'

const mine = (fraction: number, at: number, base: number) => ({ bookId: 'a', loc: 'x', fraction, label: '', at, base })
const theirs = (fraction: number, at: number) => ({ loc: 'y', fraction, label: '', at, device: 'Telefon' })

describe('kaldığın yer kararı', () => {
  it('diğer cihaz yoksa kalır, burada kayıt yoksa alır', () => {
    expect(decide(mine(.1, 5, 0), undefined)).toBe('kal')
    expect(decide(undefined, theirs(.1, 5))).toBe('al')
  })
  it('burada okunmadıysa diğer cihazın yeni yerini alır', () => expect(decide(mine(.1, 5, 5), theirs(.3, 9))).toBe('al'))
  it('iki cihazda da okunduysa sorar', () => expect(decide(mine(.2, 8, 5), theirs(.3, 9))).toBe('sor'))
  it('sorma kararı saat sırasına bağlı değildir', () => expect(decide(mine(.2, 20, 5), theirs(.3, 9))).toBe('sor'))
  it('iki cihaz aynı yerdeyse sormaz', () => expect(decide(mine(.3001, 8, 5), theirs(.3, 9))).toBe('kal'))
  it('daha önce uzlaşılmış yeri yeniden sormaz', () => expect(decide(mine(.2, 12, 9), theirs(.3, 9))).toBe('kal'))
})

describe('birleştirme', () => {
  const m = (id: string, updatedAt: number, deleted = false) => ({ id, updatedAt, deleted })
  it('yeni sürüm kazanır, eski silme yeniyi silmez', () => {
    expect(mergeNewest([m('a', 5), m('b', 5)], [m('a', 9, true), m('b', 2, true), m('c', 1)])).toEqual([m('a', 9, true), m('c', 1)])
  })
  it('bozuk kayıtları atar', () => {
    expect(parseRecord('x')).toBeNull()
    expect(parseRecord({ v: 1, books: [{ id: '../x' }, null], marks: 3 })).toEqual({ v: 1, device: '', books: [], marks: [] })
    const id = 'a'.repeat(16)
    expect(parsePositions({ v: 1, device: 'T', positions: { [id]: { loc: 'l', fraction: .5, at: 3 }, kotu: { loc: 'l', fraction: .5, at: 3 }, [id.replace('a', 'b')]: { loc: 1 } } }))
      .toEqual({ [id]: { loc: 'l', fraction: .5, at: 3, label: '', device: 'T' } })
  })
})
