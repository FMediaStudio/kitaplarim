import { useEffect, useRef, type MouseEvent } from 'react'

/** Kitaplıktan açılan sayfa işaretlenir; "Kitaplarım" düğmesi geçmişe yeni adım eklemeden oraya döner. */
export function markEntry(from: string) {
  if (!from && location.hash.length > 2 && !history.state) history.replaceState({ altta: true }, '')
}
/*
 * history.back() hemen değil, birazdan gerçekleşir. O arada başka bir sayfaya geçilirse geri adımı
 * o geçişi siler; bu durumda istenen sayfaya yeniden gidilir. O arada yeni bir pencere açılırsa sırasını bekler.
 */
let going = false, waiting: (() => void) | null = null
function stepBack(then?: () => void) {
  if (then) waiting = then
  if (going) return
  going = true
  const hash = location.hash
  let wanted = ''
  const done = () => {
    if (location.hash !== hash) { wanted = location.hash; return } // araya giren geçişin kendi bildirimi
    removeEventListener('popstate', done)
    going = false
    const next = waiting
    waiting = null
    if (history.state?.katman) history.forward()
    else if (wanted) location.hash = wanted
    else next?.()
  }
  addEventListener('popstate', done)
  history.back()
}
export function goHome() {
  if (going || history.state?.katman) stepBack(goHome)
  else if (history.state?.altta) history.back()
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
    let popped = false
    const pop = () => { popped = true; f.current() }
    const arm = () => {
      if (!history.state?.katman) history.pushState({ ...history.state, katman: true }, '')
      addEventListener('popstate', pop)
    }
    if (going) waiting = arm
    else arm()
    return () => {
      if (waiting === arm) { waiting = null; return }
      removeEventListener('popstate', pop)
      if (!popped && history.state?.katman) stepBack()
    }
  }, [open])
}
