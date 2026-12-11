const CACHE = 'ig-shell-v2';
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// Файлы приложения: сначала сеть, чтобы после выкладки сразу была новая версия. Сохранённая копия нужна только когда сети нет или она отвечает дольше 8 секунд.
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(r, { cache: 'no-cache' }).then((res) => { if (res.ok) cache.put(r, res.clone()).catch(() => {}); return res; });
    try {
      return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]);
    } catch {
      const hit = await cache.match(r);
      if (hit) { net.catch(() => {}); return hit; }
      try { return await net; } catch { return new Response('offline', { status: 503 }); }
    }
  })());
});
