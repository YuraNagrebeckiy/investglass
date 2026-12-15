// Сохраняет результаты «Общего анализа» в IndexedDB и восстанавливает их после перезагрузки страницы (iOS выгружает фоновые вкладки и память страницы теряется).
// Ничего не грузит из сети: только читает и пишет сохранённые результаты. Восстановленные результаты показываются с временем расчёта («Результаты на HH:MM»), старше 12 часов не восстанавливаются.
import { feedResults, cachedFor } from './overview.js';
import { HZS } from './engine/watch.js';

const DB = 'ig_scan', ST = 'last', MAX_AGE = 12 * 3600e3;
const seen = {};

const open = () => new Promise((res, rej) => {
  const q = indexedDB.open(DB, 1);
  q.onupgradeneeded = () => q.result.createObjectStore(ST);
  q.onsuccess = () => res(q.result);
  q.onerror = () => rej(q.error);
});

async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(ST, mode);
    let out;
    try { out = fn(t.objectStore(ST)); } catch (e) { db.close(); rej(e); return; }
    t.oncomplete = () => { db.close(); res(out && 'result' in out ? out.result : undefined); };
    t.onerror = t.onabort = () => { db.close(); rej(t.error); };
  });
}
const put = (k, v) => tx('readwrite', (s) => { s.put(v, k); });
const get = (k) => tx('readonly', (s) => s.get(k));

const plain = (x) => JSON.parse(JSON.stringify(x));

async function save(hz, results, at, stats, gate) {
  try {
    await put(hz, plain({ at, results, stats: stats || null, gate: gate || [] }));
    seen[hz] = at;
  } catch { /* нет места или хранилище закрыто: продолжаем без сохранения */ }
}

async function restore() {
  if (typeof indexedDB === 'undefined') return;
  for (const hz of HZS) {
    try {
      const rec = await get(hz);
      if (!rec || !Array.isArray(rec.results) || Date.now() - rec.at > MAX_AGE || cachedFor(hz)) continue;
      const stats = rec.stats || { done: 0, total: 0, noData: 0, passed: rec.results.length };
      feedResults(hz, { results: rec.results, stats, gate: rec.gate || [] }, rec.at);
      seen[hz] = rec.at;
    } catch { /* повреждённая запись: пропускаем */ }
  }
  window.dispatchEvent(new Event('ig-scan-restored'));
}

if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
  // Ручной просмотр: есть и статистика (сколько просмотрено), и примечания о свежести данных.
  window.addEventListener('ig-og-results', (e) => {
    const by = (e.detail && e.detail.by) || {};
    for (const hz of HZS) {
      if (!by[hz]) continue;
      const c = cachedFor(hz), at = c ? c.at : Date.now();
      save(hz, by[hz].results, at, by[hz].stats, by[hz].gate);
    }
  });
  // Автопросмотр пишет только в память страницы: замечаем новые результаты по времени расчёта.
  setInterval(() => {
    for (const hz of HZS) {
      const c = cachedFor(hz);
      if (c && c.at !== seen[hz]) save(hz, c.results, c.at, null, null);
    }
  }, 5000);
  restore();
}
