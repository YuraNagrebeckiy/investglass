// Кнопка «Общий анализ» в шапке после «Анализ»: один нажатием просматривает все доступные активы (акции и фонды Мосбиржи, металлы, валюты, крипту OKX)
// сразу на трёх горизонтах (краткосрок, среднесрок, долгосрок) и показывает только те, где сигналы совпали, структура рынка подтверждает направление и прибыль к риску после комиссий достаточна.
// Напротив каждого горизонта можно поставить галочку: тогда он пересматривается каждые 30 минут (autoscan.js), при новом совпадении звучит сигнал, а на кнопке появляется число актуальных сделок.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { HZ, runScan, lastRun } from './engine/scan.js';
import { gateResults } from './engine/gate.js';
import { loadWatch, saveWatch, loadHits, countdownText, HZS } from './engine/watch.js';
import { panelHtml } from './learn.js';
import { CLASSES, loadOverrides, profileFor, isEnabled, setEnabled } from './engine/profile.js';
import { mountProfilePanel } from './profilepanel.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>\"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
const MARKET = { crypto: 'Крипта', stock: 'Акция', fund: 'Фонд', metal: 'Металл', fx: 'Валюта' };
const HZ_KEYS = HZS;
const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
const STALE = '<p id="ogStale" class="note">Настройки изменены. Нажмите «Просканировать заново», чтобы применить их к списку.</p>';
let cancelled = false, state = null, cdTimer = null;
export let manualOpen = false;

// Результаты автопросмотра попадают сюда, чтобы кнопка «Общий анализ» показывала их сразу, без нового просмотра.
export function feedResults(hz, res, at = Date.now()) {
  if (!state) state = { by: {}, notes: [], hz, filter: 'all', dir: 'all', at: {} };
  if (!state.at) state.at = {};
  state.by[hz] = { results: res.results, stats: res.stats, gate: res.gate }; state.at[hz] = at;
}
export const cachedFor = (hz) => (state && state.by[hz] && state.at && state.at[hz] ? { results: state.by[hz].results, at: state.at[hz] } : null);
const clock = (t) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

export async function universe(note) {
  const fees = await fetch('config/fees.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  const b0 = fees && fees.brokers && fees.brokers[0];
  const stockFee = b0 ? b0.brokerRate + b0.exchangeStock : 0.001;
  const cryptoFee = (fees && fees.crypto && fees.crypto.okx && fees.crypto.okx.spot && fees.crypto.okx.spot.taker) || 0.001;
  // Классы, выключенные в «Настройках анализа», не загружаются вовсе: так просмотр идёт быстрее.
  const ovr = loadOverrides(localStorage), on = (c) => isEnabled(ovr, c);
  const list = [], seen = new Set();
  const push = (x, market, fee, load) => { const k = market + ':' + x.id; if (seen.has(k)) return; seen.add(k); list.push({ id: x.id, name: x.name || x.id, market, price: x.price, vol: x.vol, fee, load }); };
  const mx = (tf, id) => (NO_MOEX.has(tf) ? Promise.reject(new Error('tf')) : withTimeout(moex.candles(id, tf), 20000));
  const prev = moex.mode.kind;
  if (on('stock')) try {
    moex.setMode('stocks');
    const st = await moex.stocks([1, 2]);
    st.filter((x) => !(x.vol > 0) || x.vol >= 5e6).forEach((x) => push(x, 'stock', stockFee, (tf) => mx(tf, x.id)));
  } catch (e) { note('Акции: ' + e.message); } finally { moex.setMode(prev); }
  if (on('fund')) try { (await moex.funds()).filter((f) => !moex.isMoneyMarket(f) && !f.low && (!(f.vol > 0) || f.vol >= 2e6)).forEach((x) => push(x, 'fund', stockFee, (tf) => mx(tf, x.id))); } catch (e) { note('Фонды: ' + e.message); }
  if (on('metal')) try { (await moex.metals()).forEach((x) => push(x, 'metal', stockFee, (tf) => mx(tf, x.id))); } catch (e) { note('Металлы: ' + e.message); }
  if (on('fx')) ['USD', 'EUR', 'CNY'].forEach((c) => push({ id: c + 'RUB', name: c + '/RUB' }, 'fx', 0.0005, (tf) => (NO_MOEX.has(tf) ? Promise.reject(new Error('tf')) : withTimeout(moex.fx(c, tf).then((r) => r.candles), 25000))));
  if (on('crypto')) try { (await okx.topUsdt(100)).filter((x) => x.vol >= 2e6).forEach((x) => push(x, 'crypto', cryptoFee, (tf) => (NO_OKX.has(tf) ? Promise.reject(new Error('tf')) : withTimeout(okx.candles(x.id, tf, 300), 20000)))); } catch (e) { note('Крипта: ' + e.message); }
  return list;
}

async function withPatterns(results) {
  let mod = null; try { mod = await import('./candles.js'); } catch { /* без свечных фигур */ }
  if (!mod || !mod.scan) return results;
  const keep = [];
  for (const r of results) {
    try {
      const cs = r.main.map((c) => ({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c })), list = cs.length > 8 ? mod.scan(cs) : [];
      r.patterns = list.map((x) => ({ name: x.name, bias: x.bias, ago: cs.length - 1 - x.i }));
      const against = r.patterns.some((p) => p.ago === 0 && ((r.dir === 'long' && p.bias === 'bear') || (r.dir === 'short' && p.bias === 'bull')));
      if (against) continue;
    } catch { r.patterns = []; }
    keep.push(r);
  }
  return keep;
}

// Загрузка свечей с общим кэшем на время одного запуска: одни и те же свечи для трёх горизонтов не качаются повторно.
export function makeLoader() {
  const cache = new Map();
  return (a, tf) => {
    const k = a.market + ':' + a.id + ':' + tf;
    if (!cache.has(k)) cache.set(k, Promise.resolve(a.load(tf)).catch((e) => { cache.delete(k); throw e; }));
    return cache.get(k);
  };
}
export const loadQuality = () => fetch('data/quality.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

// Один горизонт: общий просмотр с правилом структуры, затем фильтр по свечным фигурам и проверка свежести данных.
export async function scanHorizon(assets, hz, { load, quality, isCancelled = () => false, onProgress } = {}) {
  // Настройки класса актива (индикаторы, параметры, стоп и тейк) читаются в момент просмотра.
  const ovr = loadOverrides(localStorage);
  const res = await runScan(assets, hz, { load, allowShort: true, structure: true, concurrency: 6, isCancelled, onProgress, profileFor: (a, k) => profileFor(ovr, a.market, k) });
  const results = await withPatterns(res.results);
  const gate = gateResults(results, quality, { cryptoCopy: okx.state.sheet, moexCopy: !!(moex.usedSnapshot && moex.usedSnapshot.sheet) });
  return { results: gate.results, stats: res.stats, gate: gate.notes };
}

function close() { cancelled = true; manualOpen = false; const o = $('ogOv'); if (o) o.remove(); }
function shell(inner) {
  let o = $('ogOv');
  if (!o) {
    o = document.createElement('div'); o.id = 'ogOv';
    o.style.cssText = 'position:fixed;inset:0;z-index:99990;background:rgba(0,0,0,.55);display:flex;align-items:flex-start;justify-content:center;padding:10px;overflow:auto';
    document.body.appendChild(o);
  }
  o.innerHTML = `<div style="background:var(--bg,#fff);color:var(--txt,#111);border-radius:18px;padding:16px;max-width:980px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.4)">${inner}</div>`;
  return o;
}

async function startAll() {
  cancelled = false; manualOpen = true;
  const notes = [], t0 = Date.now();
  shell(`<h2 style="margin:0 0 8px">Общий анализ: идёт просмотр на трёх горизонтах</h2><div id="ogProg" class="hint">Собираю список активов…</div><div style="height:8px;background:var(--field,#ddd);border-radius:6px;margin:8px 0"><div id="ogBar" style="height:8px;width:0;background:var(--info,#4A6B88);border-radius:6px"></div></div><button class="btn sm ghost" id="ogStop">Остановить</button>`);
  $('ogStop').onclick = () => { cancelled = true; $('ogProg').textContent = 'Останавливаю…'; };
  okx.state.sheet = false; okx.state.binance = false; if (moex.usedSnapshot) moex.usedSnapshot.sheet = false;
  let assets = [];
  try { assets = await universe((m) => notes.push(m)); } catch (e) { notes.push(e.message); }
  if (!assets.length) { shell(`<h2>Нет данных</h2><p>Не удалось собрать список активов.</p><p class="hint">${notes.map(esc).join('<br>')}</p><button class="btn sm" id="ogBack">Повторить</button> <button class="btn sm ghost" id="ogX">Закрыть</button>`); $('ogBack').onclick = startAll; $('ogX').onclick = close; return; }
  const load = makeLoader(), by = {}, quality = await loadQuality();
  for (let i = 0; i < HZ_KEYS.length && !cancelled; i++) {
    const hz = HZ_KEYS[i];
    const res = await scanHorizon(assets, hz, {
      load, quality, isCancelled: () => cancelled,
      onProgress: (s) => {
        const p = $('ogProg'), bar = $('ogBar'); if (!p) return;
        const el = (Date.now() - t0) / 1000, part = (i + s.done / s.total) / HZ_KEYS.length, eta = part > 0.02 ? Math.round((el / part) * (1 - part)) : 0;
        p.textContent = `Горизонт ${i + 1} из 3, ${HZ[hz].label.toLowerCase()}: просмотрено ${s.done} из ${s.total}, подходят ${s.passed}, без данных ${s.noData}. Сейчас: ${s.current}. Осталось примерно ${eta} с.`;
        bar.style.width = Math.round(part * 100) + '%';
      },
    });
    if (!$('ogOv')) return;
    by[hz] = { results: res.results, stats: res.stats, gate: res.gate };
  }
  if (!$('ogOv')) return;
  const first = HZ_KEYS.find((k) => by[k] && by[k].results.length) || HZ_KEYS.find((k) => by[k]) || 'mid';
  state = { by, notes, hz: first, filter: 'all', dir: 'all', at: Object.fromEntries(HZ_KEYS.filter((k) => by[k]).map((k) => [k, Date.now()])) };
  if (!state.by[first]) { shell(`<h2>Просмотр остановлен</h2><p class="hint">Результатов пока нет.</p><button class="btn sm" id="ogBack">Запустить снова</button> <button class="btn sm ghost" id="ogX">Закрыть</button>`); $('ogBack').onclick = startAll; $('ogX').onclick = close; return; }
  showResults();
  window.dispatchEvent(new CustomEvent('ig-og-results', { detail: { by } }));
}

function showResults() {
  const hz = state.hz, cur = state.by[hz] || { results: [], stats: { done: 0, total: 0, noData: 0 }, gate: [] }, results = cur.results, stats = cur.stats, notes = state.notes, gate = cur.gate;
  // Карточка актива и расчёт на сумму ищут запись в lastRun: там всегда результаты выбранного горизонта.
  lastRun.results = results.slice(); lastRun.horizon = hz;
  const rows = results.filter((r) => (state.filter === 'all' || r.market === state.filter) && (state.dir === 'all' || r.dir === state.dir));
  const dots = (l) => ['macd', 'ema', 'rsi'].map((k) => `<i class="dot ${esc(l[k])}"></i>`).join('');
  const markets = ['all', ...new Set(results.map((r) => r.market))];
  const tabs = HZ_KEYS.map((k) => `<button data-hz="${k}" class="${k === hz ? 'on' : ''}">${esc(HZ[k].label)}: ${state.by[k] ? state.by[k].results.length : '—'}</button>`).join('');
  const w = loadWatch(localStorage), ovr = loadOverrides(localStorage);
  const stale = state.stale ? STALE : '';
  const classes = `<div id="ogC" style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin:6px 0"><span class="hint" style="margin:0">Анализировать:</span>${Object.entries(CLASSES).filter(([c]) => c !== 'bond').map(([c, n]) => `<label style="display:inline-flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-c="${c}"${isEnabled(ovr, c) ? ' checked' : ''}> ${esc(n)}</label>`).join('')}</div><details style="margin:6px 0"><summary><b>Настройки анализа</b> <span class="hint">индикаторы, параметры, стоп и тейк для каждого класса и горизонта</span></summary><div id="ogProf"></div></details>`;
  const watch = `<div id="ogW" style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin:6px 0"><span class="hint" style="margin:0">Следить каждые 30 минут:</span>${HZ_KEYS.map((k) => `<label style="display:inline-flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-w="${k}"${w[k] ? ' checked' : ''}> ${esc(HZ[k].label)} <span class="hint" data-cd="${k}" style="margin:0"></span></label>`).join('')}</div><p class="hint" style="margin:0 0 6px">Отмеченные горизонты пересматриваются сами раз в 30 минут, пока страница открыта. При новом совпадении звучит сигнал (если включён звук 🔔), а на кнопке «Общий анализ» показано число актуальных сделок. Нажатие на кнопку открывает уже найденное и ничего не пересматривает: новый просмотр запускает только «Просканировать заново».</p>`;
  shell(`<div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Общий анализ: ${esc(HZ[hz].label.toLowerCase())}, найдено ${rows.length}</h2><div><button class="mini" id="ogAgain">Просканировать заново</button> <button class="mini" id="ogX">Закрыть</button></div></div>
  <div class="seg" id="ogH" style="margin:8px 0">${tabs}</div>${stale}${classes}${watch}
  <p class="hint">${esc(HZ[hz].note)}. Стоп и цель в ATR берутся из настроек класса актива (стандарт для этого горизонта: ${HZ[hz].stopK} и ${HZ[hz].tpK}). Результаты на ${state.at && state.at[hz] ? clock(state.at[hz]) : '—'}. Просмотрено ${stats.done} из ${stats.total}${stats.cancelled ? ' (остановлено)' : ''}, без данных ${stats.noData}. Показаны только активы, где MACD, EMA и RSI согласны на всех таймфреймах горизонта, старший тренд не против, объём не ниже 0,5 от среднего, последний пробой структуры (BOS или CHoCH) направлен в сторону сделки, цена не за опорным свингом и на пути к цели нет свежей противоположной зоны order block; на последней свече нет противоположной свечной фигуры, а прибыль к риску после комиссий не ниже порога из настроек класса (стандарт ${HZ[hz].minRR}).${notes.length ? ' Не загрузилось: ' + notes.map(esc).join('; ') + '.' : ''}</p>
  ${gate && gate.length ? `<p class="hint"><b>Свежесть данных.</b> ${gate.map(esc).join(' ')}</p>` : ''}
  <div class="seg" id="ogF">${markets.map((m) => `<button data-m="${m}" class="${m === state.filter ? 'on' : ''}">${m === 'all' ? 'Все рынки' : MARKET[m]}</button>`).join('')}</div>
  <div class="seg" id="ogDir" style="margin-top:6px">${[['all', 'Long и Short'], ['long', 'Только Long'], ['short', 'Только Short']].map(([d, t]) => `<button data-d="${d}" class="${d === state.dir ? 'on' : ''}">${t}</button>`).join('')}</div>
  ${rows.length ? `<div class="scroll"><table id="ogT"><tr><th>Актив</th><th>Рынок</th><th>Напр.</th><th>Цена</th><th>Согласие</th><th>Светофор</th><th>ATR, %</th><th>Стоп</th><th>Цель</th><th>R:R чистый</th></tr>${rows.map((r) => `<tr data-i="${results.indexOf(r)}" style="cursor:pointer"><td><b>${esc(r.name)}</b></td><td>${MARKET[r.market]}</td><td>${r.dir === 'long' ? 'Long' : 'Short' + (r.needMargin ? ' (маржа)' : '')}</td><td>${px(r.price)}</td><td>${nf(r.consensus * 100, 0)} %</td><td>${dots(r.lights)}</td><td>${nf(r.atrPct, 2)}</td><td>${px(r.stop)}</td><td>${px(r.tp)}</td><td>${nf(r.rr, 2)}</td></tr>`).join('')}</table></div>` : '<p>Сейчас нет активов, которые проходят все проверки на этом горизонте. Это нормальный результат: рынок не всегда даёт чёткие входы.</p>'}
  <div id="ogD"></div>${panelHtml()}<p class="hint">Нажмите на строку, чтобы открыть карточку. Результат не гарантирует прибыль и не является инвестиционной рекомендацией.</p>`);
  $('ogX').onclick = close; $('ogAgain').onclick = startAll;
  $('ogC').onchange = (e) => { const c = e.target.dataset && e.target.dataset.c; if (!c) return; setEnabled(localStorage, c, e.target.checked); window.dispatchEvent(new CustomEvent('ig-profiles', { detail: { cls: c } })); };
  mountProfilePanel($('ogProf'));
  $('ogH').onclick = (e) => { const k = e.target.dataset && e.target.dataset.hz; if (k && state.by[k]) { state.hz = k; state.filter = 'all'; showResults(); } };
  $('ogF').onclick = (e) => { const m = e.target.dataset && e.target.dataset.m; if (m) { state.filter = m; showResults(); } };
  $('ogDir').onclick = (e) => { const d = e.target.dataset && e.target.dataset.d; if (d) { state.dir = d; showResults(); } };
  $('ogW').onchange = (e) => {
    const k = e.target.dataset && e.target.dataset.w; if (!k) return;
    const cur2 = loadWatch(localStorage); cur2[k] = e.target.checked; saveWatch(localStorage, cur2);
    window.dispatchEvent(new CustomEvent('ig-watch', { detail: { key: k, on: e.target.checked } }));
    updCountdown();
  };
  updCountdown(); clearInterval(cdTimer); cdTimer = setInterval(updCountdown, 1000);
}

function updCountdown() {
  if (!$('ogOv')) { clearInterval(cdTimer); return; }
  const w = loadWatch(localStorage), hits = loadHits(localStorage), now = Date.now();
  for (const k of HZ_KEYS) { const el = document.querySelector(`[data-cd="${k}"]`); if (el) el.textContent = w[k] ? '(' + countdownText(true, hits[k], now) + ')' : ''; }
}

// Изменение классов или настроек делает показанный список устаревшим: об этом сообщается, пересчёт запускается кнопкой.
if (typeof window !== 'undefined') window.addEventListener('ig-profiles', () => {
  if (state) state.stale = true;
  const h = $('ogH'); if (h && !$('ogStale')) h.insertAdjacentHTML('afterend', STALE);
});

// Кнопка «Общий анализ»: если результаты уже есть (первый просмотр или автопросмотр), открывает их сразу; полный просмотр только при первом открытии и по кнопке «Просканировать заново».
function openOrScan() {
  if (state && Object.keys(state.by).length) {
    cancelled = false; manualOpen = true;
    const w = loadWatch(localStorage), have = HZ_KEYS.filter((k) => state.by[k]);
    state.hz = have.find((k) => w[k] && state.by[k].results.length) || have.find((k) => state.by[k].results.length) || have[0];
    state.filter = 'all'; state.dir = 'all';
    showResults(); return;
  }
  startAll();
}

// Кнопка стоит в шапке сразу после «Анализ». Клик не должен доходить до обработчика вкладок, у кнопки нет своей вкладки.
if (typeof document !== 'undefined') {
  const mount = () => {
    if ($('ogBtn')) return;
    const tabs = $('tabs'); if (!tabs) return;
    const b = document.createElement('button');
    b.id = 'ogBtn'; b.type = 'button'; b.textContent = 'Общий анализ';
    b.onclick = (e) => { e.stopPropagation(); openOrScan(); };
    const after = tabs.querySelector('[data-tab="scan"]');
    if (after && after.nextSibling) tabs.insertBefore(b, after.nextSibling); else tabs.appendChild(b);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
}
