// Автопросмотр горизонтов «Общего анализа»: отмеченные галочками горизонты пересматриваются раз в 30 минут, пока страница открыта.
// Фоновый просмотр не стартует сам при открытии страницы: он включается только после того, как вы запустили просмотр или отметили горизонт в этой сессии,
// и идёт только пока вкладка видна (иначе при каждом входе поднимался весь список активов).
// Окно «Общего анализа» может оставаться открытым: фоновый просмотр ждёт только пока идёт ручной (на экране кнопка «Остановить»), а не пока окно открыто.
// После пересчёта открытое окно перерисовывается само (refreshOpenWindow): нажимается текущая вкладка горизонта и возвращается выбранный фильтр рынка. Окно не трогается, если идёт ручной просмотр, в окне набирают текст или открыта карточка актива.
// При новом совпадении звучит сигнал «хорошая сделка» (если включён звук 🔔) и показывается уведомление; на кнопке «Общий анализ» стоит число актуальных сделок.
import { universe, scanHorizon, makeLoader, loadQuality, feedResults, cachedFor } from './overview.js';
import { notify } from './alerts.js';
import { HZ } from './engine/scan.js';
import { HZS, EVERY_MS, loadWatch, loadHits, saveHits, keysOf, newKeys, badgeCount, dueNow, label } from './engine/watch.js';

const $ = (id) => document.getElementById(id);
let busy = false, lastTime = 0, armed = false;
const manualScanning = () => !!$('ogStop');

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
  if (busy || manualScanning() || !list.length) return;
  busy = true;
  try {
    const notes = [], assets = await universe((m) => notes.push(m));
    if (!assets.length) return;
    const load = makeLoader(), quality = await loadQuality();
    for (const hz of list) {
      if (document.hidden) break;
      const res = await scanHorizon(assets, hz, { load, quality, isCancelled: () => document.hidden || manualScanning() });
      if (document.hidden || manualScanning()) break;
      feedResults(hz, res);
      record(hz, res.results, false);
      paint();
      refreshOpenWindow();
    }
  } catch { /* связь недоступна: повторим в следующий срок */ } finally { busy = false; paint(); }
}

function tick() {
  if (!armed || document.hidden) return;
  const w = loadWatch(localStorage); run(dueNow(w, loadHits(localStorage), Date.now(), EVERY_MS));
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
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  setInterval(tick, 60000);
  new MutationObserver(() => { if ($('ogBtn') && !$('ogBadge')) paint(); }).observe(document.body, { childList: true, subtree: true });
  paint();
}
