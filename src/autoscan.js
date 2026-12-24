// Автопросмотр горизонтов «Общего анализа»: отмеченные галочками горизонты пересматриваются раз в 30 минут, пока страница открыта (видимая или фоновая вкладка, с окном или без).
// Фоновый просмотр не стартует сам при открытии страницы, кроме случая, когда работает автоторговля (флаг ig_autotrade_run): ей нужны свежие кандидаты, поэтому в этом случае просмотр включается сразу. В остальных случаях он включается после того, как вы запустили просмотр или отметили горизонт в этой сессии.
// Видимость вкладки больше не влияет на просмотр и не отменяет его. Ограничения от браузера остаются: в фоновой вкладке таймеры замедляются до раза в минуту, а мобильные браузеры могут замораживать или выгружать скрытую вкладку.
// Окно «Общего анализа» может оставаться открытым. Фоновый просмотр ожидает ручной (кнопка «Остановить») не дольше 10 минут: если кнопка «зависла», она не блокирует торговлю.
// Защита от зависания: если просмотр идёт дольше 25 минут (связь не отвечает), он отменяется и следующая попытка идёт по таймеру. В отсчёте «пора пересматривать» показывается реальная причина ожидания (why).
// После пересчёта открытое окно перерисовывается само (refreshOpenWindow): нажимается текущая вкладка горизонта и возвращается выбранный фильтр рынка. Окно не трогается, если идёт ручной просмотр, в окне набирают текст или открыта карточка актива.
// При новом совпадении звучит сигнал «хорошая сделка» (если включён звук 🔔) и показывается уведомление; на кнопке «Общий анализ» стоит число актуальных сделок.
import { universe, scanHorizon, makeLoader, loadQuality, feedResults, cachedFor } from './overview.js';
import { notify } from './alerts.js';
import { HZ } from './engine/scan.js';
import { HZS, EVERY_MS, loadWatch, loadHits, saveHits, keysOf, newKeys, badgeCount, dueNow, label } from './engine/watch.js';

const $ = (id) => document.getElementById(id);
const RUNKEY = 'ig_autotrade_run', STUCK_MS = 25 * 60e3, MANUAL_WAIT_MS = 10 * 60e3;
let busy = false, lastTime = 0, armed = false, since = 0, token = 0, lastNote = '', manualSince = 0;
const manualScanning = () => !!$('ogStop');
const autotradeOn = () => { try { return localStorage.getItem(RUNKEY) === '1'; } catch { return false; } };
// Ручной просмотр ожидается не дольше 10 минут: зависшая кнопка «Остановить» не должна блокировать фоновый просмотр.
function manualBlocks() {
  if (!manualScanning()) { manualSince = 0; return false; }
  if (!manualSince) manualSince = Date.now();
  return Date.now() - manualSince < MANUAL_WAIT_MS;
}

// Почему просмотр сейчас не идёт (для отсчёта «пора пересматривать» в engine/watch.js).
function why() {
  if (busy) return `идёт фоновый просмотр (${Math.max(0, Math.round((Date.now() - since) / 60e3))} мин)`;
  if (manualBlocks()) return 'идёт ручной просмотр, фоновый ждёт его окончания';
  if (!armed && !autotradeOn()) return 'автоматический просмотр после открытия страницы ещё не включён: нажмите «Просканировать» или включите автоторговлю';
  if (lastNote) return lastNote;
  return 'запускаю в ближайшую минуту';
}
if (typeof globalThis !== 'undefined') globalThis.__igAutoWhy = why;

function paint() {
  const b = $('ogBtn'); if (!b) return;
  const hits = loadHits(localStorage), n = badgeCount(loadWatch(localStorage), hits);
  let s = $('ogBadge');
  if (!n) { if (s) s.remove(); b.title = ''; return; }
  if (!s) { s = document.createElement('span'); s.id = 'ogBadge'; s.style.cssText = 'display:inline-block;min-width:16px;height:16px;line-height:16px;border-radius:8px;background:#A94841;color:#fff;font-size:11px;margin-left:5px;text-align:center;padding:0 4px;vertical-align:middle'; b.appendChild(s); }
  s.textContent = String(n);
  b.title = `Актуальных сделок: ${n}. Последняя проверка ${lastTime ? new Date(lastTime).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '—'}. Нажмите, чтобы открыть найденное без нового просмотра.`;
}

function refreshOpenWindow() {
  const ov = $('ogOv');
  if (!ov || manualScanning()) return;
  const a = document.activeElement;
  if (a && ov.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  const card = $('ogD');
  if (card && card.innerHTML.trim()) return;
  const tab = ov.querySelector('#ogH button.on');
  if (!tab) return;
  const m = ov.querySelector('#ogF button.on'), market = m && m.dataset ? m.dataset.m : null;
  tab.click();
  if (market && market !== 'all') { const o2 = $('ogOv'), b = o2 && o2.querySelector(`#ogF button[data-m="${market}"]`); if (b) b.click(); }
}

// Записывает результаты просмотра горизонта; о новых совпадениях сообщает звуком и уведомлением (базовый просмотр без звука).
function record(hz, results, quiet, at = Date.now()) {
  const hits = loadHits(localStorage), prev = hits[hz] && hits[hz].keys, cur = keysOf(hz, results), fresh = newKeys(prev, cur);
  hits[hz] = { at, keys: cur }; saveHits(localStorage, hits);
  if (fresh.length && !quiet) {
    const names = results.filter((r) => fresh.includes(`${hz}:${r.market}:${r.id}:${r.dir}`)).map(label);
    notify(`${HZ[hz].label}: новых сделок ${fresh.length}`, names.slice(0, 5).join(', ') + (names.length > 5 ? ' и ещё ' + (names.length - 5) : '') + '. Откройте «Общий анализ».', 'deal');
  }
  lastTime = at;
}

async function run(list) {
  if (busy || manualBlocks() || !list.length) return;
  busy = true; since = Date.now(); lastNote = '';
  const my = ++token, cancelled = () => my !== token;
  try {
    const notes = [], assets = await universe((m) => notes.push(m));
    if (my !== token) return;
    if (!assets.length) { lastNote = 'список активов не загрузился' + (notes.length ? ' (' + String(notes[notes.length - 1]).slice(0, 80) + ')' : '') + ', повторю через минуту'; return; }
    const load = makeLoader(), quality = await loadQuality();
    for (const hz of list) {
      if (cancelled()) break;
      const res = await scanHorizon(assets, hz, { load, quality, isCancelled: cancelled });
      if (cancelled()) break;
      feedResults(hz, res);
      record(hz, res.results, false);
      paint();
      refreshOpenWindow();
    }
  } catch (e) { lastNote = 'связь недоступна' + (e && e.message ? ' (' + String(e.message).slice(0, 60) + ')' : '') + ', повторю через минуту'; } finally { if (my === token) busy = false; paint(); }
}

function tick() {
  if (busy && Date.now() - since > STUCK_MS) { token++; busy = false; lastNote = 'прошлый просмотр завис и отменён, запускаю заново'; }
  if (!armed && autotradeOn()) armed = true;
  if (!armed) return;
  const w = loadWatch(localStorage);
  run(dueNow(w, loadHits(localStorage), Date.now(), EVERY_MS));
}

if (typeof document !== 'undefined') {
  // Ручной просмотр обновляет совпадения по отмеченным горизонтам без звука: вы и так смотрите на результат.
  window.addEventListener('ig-og-results', (e) => { armed = true; const w = loadWatch(localStorage), by = e.detail.by; for (const hz of HZS) if (w[hz] && by[hz]) record(hz, by[hz].results, true); paint(); });
  window.addEventListener('ig-watch', (e) => {
    const { key, on } = e.detail;
    if (!on) { const h = loadHits(localStorage); delete h[key]; saveHits(localStorage, h); paint(); return; }
    armed = true;
    const c = cachedFor(key);
    if (c && Date.now() - c.at < EVERY_MS) { record(key, c.results, true, c.at); paint(); return; }
    run([key]);
  });
  document.addEventListener('visibilitychange', () => { tick(); });
  setInterval(tick, 60000);
  setTimeout(tick, 8000);
  new MutationObserver(() => { if ($('ogBtn') && !$('ogBadge')) paint(); }).observe(document.body, { childList: true, subtree: true });
  paint();
}
