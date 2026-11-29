const C = 'ig-shell-v2';
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== C && k.startsWith('ig-shell')) await caches.delete(k);
    await self.clients.claim();
  })());
});
// Сначала сеть, но если ответа нет за 3,5 с — сохранённая копия; сеть догружается в фоне и обновляет кэш.
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(C), hit = await cache.match(r);
    const net = fetch(r, { cache: 'no-cache' }).then((res) => { if (res.ok) cache.put(r, res.clone()).catch(() => {}); return res; });
    e.waitUntil(net.catch(() => {}));
    if (!hit) return net.catch(() => Response.error());
    return Promise.race([net.catch(() => hit), new Promise((res) => setTimeout(() => res(hit), 3500))]);
  })());
});
