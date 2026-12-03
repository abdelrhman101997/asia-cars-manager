/* V1.0.1. Bump V on every release. Network-first (5s timeout) so updates arrive fast, cache fallback offline.
   IndexedDB is never touched here. */
const V = 'asiacars-shell-v1.0.1';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'db.js', 'finance.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('asiacars-shell-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(V);
    try {
      const res = await Promise.race([fetch(r, { cache: 'no-cache' }), new Promise((_, j) => setTimeout(() => j(new Error('timeout')), 5000))]);
      if (res && res.ok) c.put(r, res.clone()); return res;
    } catch (_) {
      return (await c.match(r, { ignoreSearch: true })) || (r.mode === 'navigate' ? await c.match('index.html') : Response.error());
    }
  })());
});
