import { StrictMode, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { loadSettings, opened, saveSettings } from './db'
import { themes } from './engine/types'
import { Library } from './Library'
import { markEntry } from './nav'
import { NotesPage } from './NotesPage'
import { Reader } from './Reader'
import { SyncPage } from './SyncPage'
import { startAutoSync } from './sync'
import type { Settings } from './types'
import { notify, Toast } from './ui'
import './style.css'

const route = () => location.hash.replace(/^#\/?/, '').split('/')

function App() {
  const [path, setPath] = useState(route)
  const [settings, setSettings] = useState(loadSettings)
  const update = useCallback((p: Partial<Settings>) => setSettings(s => { const n = { ...s, ...p }; saveSettings(n); return n }), [])
  useEffect(() => { let from = route()[0]; const f = () => { markEntry(from); from = route()[0]; setPath(route()) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  useEffect(() => {
    document.documentElement.dataset.tema = settings.theme
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', path[0] === 'oku' || themes[settings.theme].dark ? themes[settings.theme].bg : '#eef2f7')
  }, [settings.theme, path])
  return <>
    {path[0] === 'oku' && path[1] ? <Reader key={path[1]} id={path[1]} at={path[2]} settings={settings} update={update} /> : path[0] === 'esitleme' ? <SyncPage /> : path[0] === 'notlar' ? <NotesPage /> : <Library settings={settings} update={update} />}
    <Toast />
  </>
}

const root = createRoot(document.getElementById('root')!)
root.render(<StrictMode><App /></StrictMode>)
opened.then(startAutoSync, e => {
  console.warn(e)
  root.render(<div className="kitaplik"><header className="kbas"><h1>Kitaplarım</h1></header><main><div className="bos"><h2>Kitaplığın açılamadı</h2><p>Tarayıcın bu sitenin cihazında veri saklamasına izin vermiyor. Gizli pencereden çık ya da tarayıcı ayarlarından bu siteye veri saklama izni ver, sonra sayfayı yenile.</p></div></main></div>)
})

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(reg => {
    const offer = (w: ServiceWorker | null) => { if (w && navigator.serviceWorker.controller) notify('Yeni sürüm hazır', 'Yenile', () => w.postMessage('yenile'), 0) }
    offer(reg.waiting)
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w) }) })
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}) })
  }).catch(e => console.warn(e))
  let had = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true })
}
