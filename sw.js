const CACHE = 'ig-shell';
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
// Файлы приложения: если сеть ответила быстро (до 1,5 с), отдаём свежее; иначе сразу показываем сохранённое и обновляем в фоне.
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), hit = await cache.match(r);
    const fresh = fetch(r, { cache: 'no-cache' }).then((res) => { if (res.ok) cache.put(r, res.clone()).catch(() => {}); return res; });
    if (!hit) return fresh.catch(() => new Response('offline', { status: 503 }));
    fresh.catch(() => {});
    return Promise.race([fresh.catch(() => hit), new Promise((ok) => setTimeout(() => ok(hit), 1500))]);
  })());
});
