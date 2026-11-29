const CACHE = 'ig-shell-v2';
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
// Сеть первая, но если ответа нет за 3 секунды, отдаём сохранённую копию: приложение открывается даже при плохой связи.
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(r, { cache: 'no-cache' }).then((res) => { if (res && res.ok) cache.put(r, res.clone()).catch(() => {}); return res; });
    net.catch(() => {});
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 3000));
    try {
      const first = await Promise.race([net, timeout]);
      if (first) return first;
      const hit = await cache.match(r);
      return hit || net;
    } catch (err) {
      const hit = await cache.match(r);
      if (hit) return hit;
      throw err;
    }
  })());
});
