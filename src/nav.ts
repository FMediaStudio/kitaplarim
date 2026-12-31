import { useEffect, useRef, type MouseEvent } from 'react'

/** Kitaplıktan açılan sayfa işaretlenir; "Kitaplarım" düğmesi geçmişe yeni adım eklemeden oraya döner. */
export function markEntry(from: string) {
  if (!from && location.hash.length > 2 && !history.state) history.replaceState({ altta: true }, '')
}
export function goHome() {
  const s = history.state
  if (s?.katman) {
    addEventListener('popstate', () => goHome(), { once: true })
    history.back()
  } else if (s?.altta) history.back()
  else location.replace('#/')
}
export const homeLink = (e: MouseEvent) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return
  e.preventDefault()
  goHome()
}

/** Panel açıkken telefonun Geri tuşu sayfadan çıkmaz, paneli kapatır. */
export function useBackCloses(open: boolean, close: () => void) {
  const f = useRef(close)
  f.current = close
  useEffect(() => {
    if (!open) return
    if (!history.state?.katman) history.pushState({ ...history.state, katman: true }, '')
    let popped = false
    const pop = () => { popped = true; f.current() }
    addEventListener('popstate', pop)
    return () => {
      removeEventListener('popstate', pop)
      if (!popped && history.state?.katman) history.back()
    }
  }, [open])
}
