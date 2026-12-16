const CACHE = 'ig-shell-v3', MAX_ENTRIES = 220;
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// В кэше хранятся только файлы приложения (страницы, скрипты, стили, значки, небольшие настройки). Большие файлы данных (папка data) в кэш не кладутся:
// они нужны редко и занимали бы место на телефоне. Лишние записи удаляются, когда их больше MAX_ENTRIES.
const cacheable = (url) => !/\/data\//.test(url.pathname);
async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}
// Файлы приложения: сначала сеть, чтобы после выкладки сразу была новая версия. Сохранённая копия нужна только когда сети нет или она отвечает дольше 8 секунд.
self.addEventListener('fetch', (e) => {
  const r = e.request, url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== location.origin) return;
  if (!cacheable(url)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(r, { cache: 'no-cache' }).then((res) => { if (res.ok) cache.put(r, res.clone()).then(() => trim(cache)).catch(() => {}); return res; });
    try {
      return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]);
    } catch {
      const hit = await cache.match(r);
      if (hit) { net.catch(() => {}); return hit; }
      try { return await net; } catch { return new Response('offline', { status: 503 }); }
    }
  })());
});
