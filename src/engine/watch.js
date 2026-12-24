// Автопросмотр горизонтов: какие горизонты отмечены, какие совпадения уже были, что появилось нового.
export const WATCH_KEY = 'ig_og_watch', HITS_KEY = 'ig_og_hits', EVERY_MS = 30 * 60 * 1000;
export const HZS = ['short', 'mid', 'long'];

export const hitKey = (hz, r) => `${hz}:${r.market}:${r.id}:${r.dir}`;
export const keysOf = (hz, results) => results.map((r) => hitKey(hz, r));

// Новые совпадения: те, которых не было в прошлом просмотре. Если прошлого просмотра нет (prev === undefined), это базовый просмотр: новых нет.
export const newKeys = (prev, cur) => (Array.isArray(prev) ? cur.filter((k) => !prev.includes(k)) : []);

export const loadWatch = (storage) => { try { const v = JSON.parse(storage.getItem(WATCH_KEY)); return { short: !!(v && v.short), mid: !!(v && v.mid), long: !!(v && v.long) }; } catch { return { short: false, mid: false, long: false }; } };
export const saveWatch = (storage, w) => storage.setItem(WATCH_KEY, JSON.stringify({ short: !!w.short, mid: !!w.mid, long: !!w.long }));
export const loadHits = (storage) => { try { const v = JSON.parse(storage.getItem(HITS_KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
export const saveHits = (storage, h) => storage.setItem(HITS_KEY, JSON.stringify(h));

// Сколько совпадений актуально сейчас по отмеченным горизонтам.
export const badgeCount = (watch, hits) => HZS.reduce((a, k) => a + (watch[k] && hits[k] && Array.isArray(hits[k].keys) ? hits[k].keys.length : 0), 0);

export const dueNow = (watch, hits, now, every = EVERY_MS) => HZS.filter((k) => watch[k] && (!hits[k] || !(hits[k].at > 0) || now - hits[k].at >= every));

export const label = (r) => `${r.name} ${r.dir === 'long' ? 'Long' : 'Short'}`;

// Обратный отсчёт: когда у горизонта следующий просмотр и как показать остаток времени.
export const nextAt = (hit, every = EVERY_MS) => (hit && hit.at > 0 ? hit.at + every : null);
export const fmtLeft = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(s / 60); return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
// Когда срок уже прошёл, в тексте показывается реальная причина ожидания, если autoscan.js её предоставил (globalThis.__igAutoWhy).
export function countdownText(on, hit, now, every = EVERY_MS) {
  if (!on) return '';
  const at = nextAt(hit, every);
  if (at == null) return 'просмотр ещё не выполнялся';
  const left = at - now;
  if (left > 0) return 'следующий просмотр через ' + fmtLeft(left);
  let w = '';
  try { w = typeof globalThis.__igAutoWhy === 'function' ? String(globalThis.__igAutoWhy() || '') : ''; } catch { w = ''; }
  return 'пора пересматривать' + (w ? ': ' + w : ': запускаю в ближайшую минуту');
}
