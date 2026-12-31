import { useEffect, useMemo, useRef, useState } from 'react'
import { detector, pairText, qrPath, readPair, type Pair } from './pair'

const SURE = 60

/** Bağlı cihazda: diğer cihazın okutacağı kod. Süre dolunca ya da sayfa gizlenince kapanır. */
export function PairCode({ pair, onClose }: { pair: Pair; onClose(): void }) {
  const [left, setLeft] = useState(SURE)
  const { d, size } = useMemo(() => qrPath(pairText(pair)), [pair])
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const end = Date.now() + SURE * 1000
    const t = setInterval(() => { const n = Math.ceil((end - Date.now()) / 1000); if (n <= 0) close.current(); else setLeft(n) }, 500)
    const hide = () => { if (document.hidden) close.current() }
    document.addEventListener('visibilitychange', hide)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', hide) }
  }, [])
  return <section className="kutu" aria-label="Telefonu bağla">
    <p>Telefonunda Kitaplarım’ı aç, <b>Diğer cihazınla eşitle</b> ve <b>Kare kodu okut</b>’a dokun. Kodu telefonun kendi kamerasıyla değil, uygulamadan okut.</p>
    <svg className="karekod" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label="Telefonla okutulacak kare kod" shapeRendering="crispEdges"><rect x="-4" y="-4" width={size + 8} height={size + 8} fill="#fff" /><path d={d} fill="#000" /></svg>
    <p className="soluk">Kod erişim anahtarını içerir; kimseye gösterme, fotoğrafını çekme. {left} saniye sonra kapanır.</p>
    <button type="button" className="cerceve" onClick={onClose}>Kodu gizle</button>
  </section>
}

/** Yeni cihazda: kamerayla kodu okur. Görüntü cihazdan çıkmaz, kaydedilmez. */
export function PairScan({ onFound, onClose }: { onFound(p: Pair): void; onClose(): void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [note, setNote] = useState('Bilgisayardaki kare kodu çerçeveye al.')
  const [failed, setFailed] = useState(false)
  const found = useRef(onFound)
  found.current = onFound
  useEffect(() => {
    let alive = true, stream: MediaStream | null = null, timer = 0
    const stop = () => { alive = false; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()) }
    ;(async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false })
        if (!alive) return s.getTracks().forEach(t => t.stop())
        stream = s
        const v = video.current!
        v.srcObject = s
        await v.play()
        const d = detector()
        const look = async () => {
          if (!alive) return
          const codes = await d.detect(v).catch(() => [])
          if (!alive) return
          for (const c of codes) {
            const p = readPair(c.rawValue)
            if (p) { stop(); navigator.vibrate?.(60); return found.current(p) }
          }
          if (codes.length) setNote('Bu kod Kitaplarım’a ait değil. Bilgisayarda "Telefonu bağla" ile açılan kodu okut.')
          timer = window.setTimeout(look, 200)
        }
        look()
      } catch (e) {
        if (!alive) return
        setFailed(true)
        setNote((e as Error)?.name === 'NotAllowedError' ? 'Kamera izni verilmedi. Tarayıcının site ayarlarından kameraya izin ver ya da bilgileri aşağıya elle gir.' : 'Kamera açılamadı. Bilgileri aşağıya elle girebilirsin.')
      }
    })()
    return stop
  }, [])
  return <section className="kutu" aria-label="Kare kodu okut">
    {!failed && <video ref={video} className="kamera" muted playsInline aria-label="Kamera görüntüsü" />}
    <p role="status">{note}</p>
    <button type="button" className="cerceve" onClick={onClose}>{failed ? 'Kapat' : 'Vazgeç'}</button>
  </section>
}
