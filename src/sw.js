const SURUM = 'kitaplarim-__SURUM__'
const DOSYALAR = __DOSYALAR__
const EK = 'kitaplarim-ek'

self.addEventListener('install', e => e.waitUntil(caches.open(SURUM).then(c =>
  c.addAll(DOSYALAR.map(f => new Request(f, { cache: 'reload' }))))))
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('kitaplarim-') && k !== SURUM && k !== EK) await caches.delete(k)
  await self.clients.claim()
})()))
self.addEventListener('message', e => { if (e.data === 'yenile') self.skipWaiting() })
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  e.respondWith((async () => {
    const page = e.request.mode === 'navigate'
    const hit = await (await caches.open(SURUM)).match(page ? 'index.html' : e.request, { ignoreSearch: true, ignoreVary: true })
    if (hit) return hit
    const ses = u.pathname.includes('/ses/') // doğal sesleri sayfa kendisi indirip saklar
    if (!ses && !/\/(pdfjs|yazi)\//.test(u.pathname)) return fetch(e.request)
    const ek = await caches.open(EK), old = await ek.match(e.request, { ignoreVary: true })
    if (old) return old
    const res = await fetch(e.request)
    if (res.ok && !ses) ek.put(e.request, res.clone())
    return res
  })())
})
