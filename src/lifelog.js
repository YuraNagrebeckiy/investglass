// Журнал перезапусков страницы: помогает понять, почему приложение само перезагрузилось (система выгрузила вкладку из-за памяти или страница обновилась).
// Раз в 5 секунд пишет в localStorage время, пока страница жива, и видима ли она. При следующем запуске сравнивает с записью прошлого запуска и сохраняет вывод в lastLife.
const KEY = 'ig_life', LAST = 'ig_life_last', STARTS = 'ig_starts';
export const LOOP_LIMIT = 3, LOOP_WINDOW = 5 * 60e3;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* нет места */ } };

export function diagnose(prev, now, navType) {
  if (!prev || !prev.alive) return null;
  let why;
  if (navType === 'reload') why = 'страница обновлена командой перезагрузки';
  else if (prev.ended === 'pagehide') why = 'страница была закрыта или выгружена при сворачивании';
  else if (prev.vis === 'hidden') why = 'страница была в фоне, и её выгрузила система, обычно из-за нехватки памяти';
  else why = 'страница перезагрузилась, пока была на экране: нехватка памяти или ошибка в приложении';
  return { at: now, gapSec: Math.round((now - prev.alive) / 1000), ranSec: Math.round((prev.alive - prev.start) / 1000), nav: navType || null, why };
}

// Запуски страницы за последние минуты: если страница перезапускалась LOOP_LIMIT раз и больше, приложение грузится в облегчённом режиме (boot.js), чтобы не крутиться в петле перезагрузок.
export const recentStarts = (list, now, windowMs = LOOP_WINDOW) => (Array.isArray(list) ? list : []).filter((t) => Number.isFinite(t) && now - t >= 0 && now - t < windowMs);
export const isLoop = (starts) => starts.length >= LOOP_LIMIT;

export let lastLife = read(LAST);
export let loopGuard = false, startCount = 0;
if (typeof document !== 'undefined') {
  const now = Date.now(), nav = typeof performance !== 'undefined' && performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
  const starts = recentStarts(read(STARTS), now);
  starts.push(now);
  write(STARTS, starts.slice(-10));
  startCount = starts.length; loopGuard = isLoop(starts);
  const d = diagnose(read(KEY), now, nav && nav.type);
  if (d) { lastLife = d; write(LAST, d); }
  const cur = { start: now, alive: now, vis: document.visibilityState, ended: null };
  const save = () => { cur.alive = Date.now(); cur.vis = document.visibilityState; write(KEY, cur); };
  save();
  setInterval(save, 5000);
  document.addEventListener('visibilitychange', save);
  window.addEventListener('pagehide', () => { cur.ended = 'pagehide'; save(); });
  window.addEventListener('pageshow', () => { cur.ended = null; save(); });
}
