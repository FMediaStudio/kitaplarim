import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Icon } from './icons'

export function Sheet({ title, onClose, children, className = '', modal }: { title: string; onClose(): void; children: ReactNode; className?: string; modal?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  const [before] = useState(() => document.activeElement as HTMLElement | null) // alanlar odaklanmadan önce okunur
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    // İçeride kendiliğinden odaklanan bir alan varsa odak ondan alınmaz.
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current() } }
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('keydown', key, true); before?.focus?.({ preventScroll: true }) }
  }, [])
  return <section ref={ref} className={`sheet ${className}`} role="dialog" aria-modal={modal} aria-label={title} tabIndex={-1}>
    <header><h2>{title}</h2><button type="button" className="icon" aria-label="Kapat" onClick={onClose}><Icon name="close" /></button></header>
    {children}
  </section>
}

let toast: { text: string; action?: string; run?: () => void } | null = null
let timer = 0
const subs = new Set<() => void>()
export function notify(text: string, action?: string, run?: () => void, ms = action ? 7000 : 3500) {
  toast = { text, action, run }
  clearTimeout(timer)
  if (ms) timer = window.setTimeout(() => { toast = null; subs.forEach(f => f()) }, ms)
  subs.forEach(f => f())
}
export function Toast() {
  const t = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => toast)
  const clear = () => { toast = null; subs.forEach(f => f()) }
  return <div className="toast-yeri" role="status" aria-live="polite">{t && <div className="toast"><span>{t.text}</span>
    {t.action && <button type="button" onClick={() => { clear(); t.run?.() }}>{t.action}</button>}
    <button type="button" className="icon" aria-label="Bildirimi kapat" onClick={clear}><Icon name="close" size={20} /></button></div>}</div>
}

export const ago = (at: number, now = Date.now()) => {
  const m = Math.round((now - at) / 60000)
  if (m < 1) return 'az önce'
  if (m < 60) return `${m} dakika önce`
  if (m < 1440) return `${Math.round(m / 60)} saat önce`
  return new Date(at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })
}
