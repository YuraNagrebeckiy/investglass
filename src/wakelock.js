// Удерживает экран включённым (Screen Wake Lock), пока идёт просмотр «Общего анализа»: иначе iPhone гасит экран, вкладка уходит в фон и просмотр обрывается.
// Если браузер не поддерживает Wake Lock, модуль ничего не делает. Блокировка снимается, когда просмотр закончился или остановлен, и возвращается, если вы вернулись на вкладку.
// hold(имя, true|false) для других модулей (например, автоторговли): экран держится, пока есть хотя бы один активный запрос.
const wanted = new Set();
let lock = null, busy = false, again = false;

export const supported = () => typeof navigator !== 'undefined' && !!navigator.wakeLock;
export const active = () => !!lock;

async function sync() {
  if (!supported()) return;
  if (busy) { again = true; return; }
  busy = true;
  try {
    do {
      again = false;
      const need = wanted.size > 0 && !document.hidden;
      if (need && !lock) {
        try {
          const l = await navigator.wakeLock.request('screen');
          lock = l;
          l.addEventListener('release', () => { if (lock === l) lock = null; });
        } catch { /* браузер отказал (например, экономия заряда): работаем без блокировки */ }
      } else if (!need && lock) {
        const l = lock; lock = null;
        try { await l.release(); } catch { /* уже снята */ }
      }
    } while (again);
  } finally { busy = false; }
}

export function hold(name, on) {
  const had = wanted.has(name);
  if (on && !had) wanted.add(name); else if (!on && had) wanted.delete(name); else return;
  sync();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', sync);
  // Просмотр «Общего анализа» показывает кнопку «Остановить» (ogStop) только пока идёт: это и есть признак работающего скана.
  const watch = () => hold('scan', !!document.getElementById('ogStop'));
  const start = () => { new MutationObserver(watch).observe(document.body, { childList: true, subtree: true }); watch(); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
}
