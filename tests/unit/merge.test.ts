import { describe, expect, it } from 'vitest'
import { joinNotes, mergeBook, mergeMark, order, parsePositions, parseRecord, settle } from '../../src/merge'
import type { Book, Mark, Position, RemotePosition, Seen } from '../../src/types'

const A = 'aaaaaaaa', B = 'bbbbbbbb', C = 'cccccccc'
const at = (fraction: number, by: string, seen: Seen): RemotePosition => ({ loc: `y${fraction}`, fraction, label: '', at: seen[by], by, seen, device: by })
const mine = (fraction: number, by: string, seen: Seen): Position => ({ bookId: 'k', loc: 'x', fraction, label: '', at: seen[by], by, seen })
const mark = (p: Partial<Mark>): Mark => ({ id: 'm', bookId: 'k', kind: 'line', loc: '', text: '', note: '', color: 'altin', label: '', fraction: 0, createdAt: 1, updatedAt: 1, ...p })

describe('kaldığın yer kararı', () => {
  it('diğer cihaz yoksa kalır, burada kayıt yoksa alır', () => {
    expect(settle(mine(.1, A, { [A]: 5 }), [], A)).toEqual({})
    expect(settle(undefined, [at(.1, B, { [B]: 5 })], A).take?.fraction).toBe(.1)
  })
  it('buradaki yeri görüp ilerleten cihazın yerini, saati geride olsa bile alır', () =>
    expect(settle(mine(.23, A, { [A]: 9000 }), [at(.83, B, { [A]: 9000, [B]: 40 })], A).take?.fraction).toBe(.83))
  it('birbirinden habersiz okunduysa hangi saat ileri olursa olsun sorar', () => {
    for (const [x, y] of [[8, 9], [900, 9]]) {
      const r = settle(mine(.2, A, { [A]: x, [C]: 1 }), [at(.3, B, { [B]: y, [C]: 1 })], A)
      expect([r.take, r.ask?.fraction]).toEqual([undefined, .3])
    }
  })
  it('aynı yerdeyseler sormaz, ikisini de görülmüş sayar', () =>
    expect(settle(mine(.3001, A, { [A]: 8 }), [at(.3, B, { [B]: 9 })], A)).toEqual({ seen: { [A]: 8, [B]: 9 }, take: undefined, ask: undefined }))
  it('yanıtlanmış soruyu iki cihazda da yeniden sormaz', () => {
    const answer = { [A]: 12, [B]: 9 }
    expect(settle(mine(.2, A, answer), [at(.3, B, { [B]: 9 })], A)).toEqual({})
    expect(settle(mine(.3, B, { [B]: 9 }), [at(.2, A, answer)], B).take?.fraction).toBe(.2)
  })
  it('üçüncü cihaz soru sormadan en son okunan yeri gösterir ve çakışmayı gizlemez', () => {
    const a = at(.8, A, { [A]: 10, [C]: 1 }), b = at(.3, B, { [B]: 12, [C]: 1 })
    expect(settle(mine(.1, C, { [C]: 1 }), [a, b], C)).toMatchObject({ take: { fraction: .3 }, ask: undefined })
    expect(settle(mine(.8, A, a.seen), [b, { ...b, device: 'C' }], A).ask?.fraction).toBe(.3)
  })
})

describe('birleştirme', () => {
  it('sıra saate değil görülen değişikliklere bakar', () => {
    expect(order({ [A]: 5 }, { [A]: 5, [B]: 1 })).toBe('eski')
    expect(order({ [A]: 6 }, { [A]: 5, [B]: 1 })).toBe('ayri')
    expect(order({}, {})).toBe('ayni')
  })
  it('saati ileri cihazın eski sürümü yeni düzenlemeyi ezmez', () => {
    const old = mark({ note: 'eski', updatedAt: 99999, seen: { [A]: 99999 } }), now = mark({ note: 'yeni', updatedAt: 50, seen: { [A]: 99999, [B]: 50 } })
    expect(mergeMark(now, old)).toBeNull()
    expect(mergeMark(old, now)?.note).toBe('yeni')
  })
  it('habersiz yazılan iki not da kalır ve cihazlar aynı sonuca varır', () => {
    const x = mark({ note: 'ev', updatedAt: 5, seen: { [A]: 5 } }), y = mark({ note: 'okul', color: 'mavi', updatedAt: 7, seen: { [B]: 7 } })
    const r = mergeMark(x, y)!
    expect(r).toEqual(mergeMark(y, x))
    expect(r).toMatchObject({ note: 'ev\n\nokul', color: 'mavi', seen: { [A]: 5, [B]: 7 } })
    expect(mergeMark(x, r)).toEqual(r)
    expect(joinNotes('ev', 'ev ve okul')).toBe('ev ve okul')
    expect(joinNotes('a1\n\nb1', 'b1\n\nc1')).toBe('a1\n\nb1\n\nc1')
  })
  it('rastgele üç cihazda hiçbir not kaybolmaz ve herkes aynı metne varır', () => {
    let x = 7
    const rnd = (n: number) => (x = (x * 48271) % 2147483647) % n
    for (let tur = 0; tur < 1500; tur++) {
      const ids = [A, B, C], clock = [864e5, 0, -72e5], sayac = [0, 0, 0]
      const have = ids.map(() => mark({ note: '', seen: { [A]: 1 } })), written: { text: string; seen: Seen }[] = []
      const take = (i: number, m: Mark) => { have[i] = mergeMark(have[i], m) ?? have[i] }
      for (let k = 0; k < 12; k++) {
        const i = rnd(3)
        if (rnd(2)) take(i, have[rnd(3)])
        else {
          const at = clock[i] + 1e6 + k + ++sayac[i], text = `not ${k}.`
          have[i] = { ...have[i], note: have[i].note ? `${have[i].note}\n\n${text}` : text, updatedAt: at, seen: { ...have[i].seen, [ids[i]]: (have[i].seen![ids[i]] ?? 0) + 1 } }
          written.push({ text, seen: have[i].seen! })
        }
      }
      for (let k = 0; k < 4; k++) for (const i of [0, 1, 2]) for (const j of [0, 1, 2]) take(i, have[j])
      expect(have[1]).toEqual(have[0]); expect(have[2]).toEqual(have[0])
      const lines = have[0].note.split('\n\n')
      expect(new Set(lines).size).toBe(lines.length)
      for (const w of written) expect(lines).toContain(w.text)
      for (const i of [0, 1, 2]) expect(mergeMark(have[i], have[(i + 1) % 3])).toBeNull()
    }
  })
  it('ilk sürümden kalan kayıtlar da birleşir', () => {
    const eski = (p: Partial<Mark>) => parseRecord({ v: 1, books: [], marks: [{ ...mark(p), bookId: 'a'.repeat(16) }] })!.marks[0]
    expect(mergeMark(eski({ note: 'x', updatedAt: 1 }), eski({ note: 'y', updatedAt: 2 }))?.note).toBe('y')
    expect(mergeMark(eski({ note: 'y', updatedAt: 2 }), eski({ note: 'x', updatedAt: 1 }))).toBeNull()
  })
  it('silmeden habersiz düzenlenen kalır, bilerek silinen silinir', () => {
    const live = mark({ note: 'x', updatedAt: 5, seen: { [A]: 5 } })
    expect(mergeMark(live, mark({ deleted: true, updatedAt: 9, seen: { [B]: 9 } }))?.deleted).toBeFalsy()
    expect(mergeMark(live, mark({ deleted: true, updatedAt: 1, seen: { [A]: 5, [B]: 1 } }))?.deleted).toBe(true)
    const b = { id: 'a', updatedAt: 1, seen: { [A]: 1 } } as unknown as Book
    expect(mergeBook({ ...b, deleted: true, seen: { [A]: 1, [B]: 1 } }, { ...b, seen: { [A]: 2 } })?.deleted).toBeFalsy()
  })
  it('bozuk kayıtları atar', () => {
    expect(parseRecord('x')).toBeNull()
    expect(parseRecord({ v: 1, books: [{ id: '../x' }, null], marks: 3 })).toEqual({ v: 1, device: '', books: [], marks: [] })
    const id = 'a'.repeat(16), p = { loc: 'l', fraction: .5, at: 3, by: A, seen: { [A]: 3, __proto__x: 1, [B]: 'x', [C]: 1e300 } }
    expect(parsePositions({ v: 1, device: 'T', positions: { [id]: p, kotu: p, [id.replace('a', 'b')]: { loc: 1 }, [id.replace('a', 'c')]: { ...p, by: '../x' } } }))
      .toEqual({ [id]: { loc: 'l', fraction: .5, at: 3, label: '', by: A, seen: { [A]: 3 }, device: 'T' } })
  })
})
