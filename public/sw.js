/**
 * Adds the two cross-origin isolation headers on hosts that cannot send them (GitHub Pages),
 * so the cutout model can use several CPU threads. Registered by src/isolation.ts.
 * Only the page and worker scripts need the headers; everything else goes straight to the network.
 * Nothing is cached here.
 */
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate' && e.request.destination !== 'worker') return
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.status === 0) return res // a redirect the browser follows itself
      const headers = new Headers(res.headers)
      headers.set('Cross-Origin-Opener-Policy', 'same-origin')
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
    }),
  )
})
