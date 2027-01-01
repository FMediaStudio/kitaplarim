import { useEffect, useState, useSyncExternalStore } from 'react'
import { getWork, subscribe } from './tarama/is'
import type { Scan } from './tarama/kucult'
import { Sheet } from './ui'

export type Choice = 'kucult' | 'oldugu' | null
export interface Ask { name: string; size: number; scan: Scan; onShelf: boolean; answer(c: Choice, ocr: boolean): void }

const mb = (n: number) => `${Math.max(1, Math.round(n / 1048576)).toLocaleString('tr-TR')} MB`

export function ShrinkSheet({ ask }: { ask: Ask }) {
  const [ocr, setOcr] = useState(true), [src, setSrc] = useState<[string, string]>()
  const { scan } = ask
  useEffect(() => {
    const u: [string, string] = [URL.createObjectURL(scan.before), URL.createObjectURL(scan.after)]
    setSrc(u)
    return () => u.forEach(x => URL.revokeObjectURL(x))
  }, [scan])
  const keep = <button type="button" className={scan.pictures ? 'dolu' : 'cerceve'} onClick={() => ask.answer(ask.onShelf ? null : 'oldugu', false)}>{ask.onShelf ? 'Vazgeç' : 'Olduğu gibi ekle'}</button>
  const go = <button type="button" className={scan.pictures ? 'cerceve' : 'dolu'} onClick={() => ask.answer('kucult', ocr)}>Küçült</button>
  return <Sheet modal className="kucult" title={`“${ask.name}” küçültülsün mü?`} onClose={() => ask.answer(null, false)}>
    <p>Bu PDF taranmış: {scan.pages.toLocaleString('tr-TR')} sayfanın hepsi fotoğraf. {mb(ask.size)} yerine yaklaşık <b>{mb(scan.estimate)}</b> olabilir.</p>
    {scan.pictures
      ? <p className="hata">Bu kitap resim ağırlıklı görünüyor. Küçültünce resimlerin kalitesi düşer; olduğu gibi eklemen daha iyi.</p>
      : <p className="soluk">Kâğıdın rengi gider, yazı siyah-beyaz olur. Resimli sayfalar renkli kalır. {ask.onShelf ? 'Raftaki kitap silinmez.' : 'Bilgisayarındaki dosya değişmez.'}</p>}
    {src && <div className="ikili">
      <figure><img src={src[0]} alt="Sayfanın şimdiki hali" /><figcaption>Şimdi</figcaption></figure>
      <figure><img src={src[1]} alt="Sayfanın küçültülmüş hali" /><figcaption>Küçültünce</figcaption></figure>
    </div>}
    <label className="onay"><input type="checkbox" checked={ocr} onChange={e => setOcr(e.target.checked)} /><span>Türkçe yazıyı da tanı<small>Arama, çizme ve sesli okuma için gerekir. Kalın kitapta uzun sürer; arada harf yanlış okunabilir.</small></span></label>
    <div className="ikili">{keep}{go}</div>
  </Sheet>
}

export function ShrinkLine() {
  const w = useSyncExternalStore(subscribe, getWork)
  if (!w) return null
  const left = w.done > 7 ? Math.ceil((Date.now() - w.started) / w.done * (w.total - w.done) / 60000) : 0
  return <div className="kucultme">
    <p>“{w.name}” küçültülüyor: {w.done} / {w.total}{left ? `, yaklaşık ${left} dakika kaldı` : ''}</p>
    <button type="button" onClick={w.stop}>Durdur</button>
    <progress max={w.total} value={w.done} aria-label="Küçültme ilerlemesi" />
    <p className="soluk">Bu pencereyi kapatma. Bu sırada kitap okuyabilirsin.</p>
  </div>
}
