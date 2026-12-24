const name = 'folio-__REVISION__'
const files = __SHELL__
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(name)
      await cache.addAll(files)
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const id of await caches.keys())
        if (id.startsWith('folio-') && id !== name) await caches.delete(id)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const req = event.request,
    url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin || url.search) return
  const key = url.pathname === '/index.html' ? '/' : url.pathname
  if (!files.includes(key) && !key.startsWith('/vendor/') && !key.startsWith('/assets/')) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(name)
      const hit = await cache.match(key)
      // A browser rejects a redirected response when replayed for a page navigation.
      if (hit && !hit.redirected) return hit
      const res = await fetch(req)
      if (res.ok && !res.redirected && res.status === 200) {
        try {
          await cache.put(key, res.clone())
        } catch {}
      }
      return res
    })(),
  )
})
