// Кнопка «Общий анализ» в шапке после «Анализ»: один нажатием просматривает все доступные активы (акции и фонды Мосбиржи, металлы, валюты, крипту OKX)
// сразу на трёх горизонтах (краткосрок, среднесрок, долгосрок) и показывает те, где сигнал ядра допущен к входу по единым правилам (engine/corescan.js): три индикатора на основном таймфрейме, подтверждение старшего таймфрейма,
// затем ADX, объём, структура рынка, уровни, прибыль к риску после комиссий и оценка 0–100 (score100.js). Недопущенные с причинами показываются отдельным списком.
// Напротив каждого горизонта можно поставить галочку: тогда он пересматривается каждые 30 минут (autoscan.js), при новом совпадении звучит сигнал, а на кнопке появляется число актуальных сделок.
// Стиль отбора (пороги оборота), эшелоны акций и валютные пары БКС берутся из engine/scanplan.js, выбор делает scanopts.js.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { HZ, lastRun } from './engine/scan.js';
import { runCoreScan } from './engine/corescan.js';
import { horizonSpec } from './engine/horizons.js';
import { gateResults } from './engine/gate.js';
import { loadWatch, saveWatch, loadHits, countdownText, HZS } from './engine/watch.js';
import { panelHtml } from './learn.js';
import { CLASSES, loadOverrides, isEnabled, setEnabled } from './engine/profile.js';
import { readStyle, readLevels, volMin, passCrypto, passLiquid, FX_BCS, makeFeed, classCounts, CLASS_ORDER, CLASS_TITLE, STYLES, STEPS } from './engine/scanplan.js';
import './scanopts.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>\"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
const MARKET = { crypto: 'Крипта', stock: 'Акция', fund: 'Фонд', metal: 'Металл', fx: 'Валюта' };
const HZ_KEYS = HZS;
const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
const STALE = '<p id="ogStale" class="note">Набор анализируемых классов изменён. Нажмите «Просканировать заново», чтобы применить его к списку.</p>';
// Что мешает входу: короткие названия причин отказа (коды из entrygate.js и score100.js).
const WHY = {
  adx_flat: 'ADX ниже 20: выраженного тренда нет', adx_against: 'ADX 25 и выше против сделки', entry_red: 'красный индикатор на уточняющем таймфрейме', news_against: 'новости против направления',
  low_score: 'оценка ниже порога 75', structure: 'структура рынка не подтверждает', level: 'встречный уровень ближе 1,5 ATR', chased: 'цена ушла от сигнала дальше 0,5 ATR', confirm_red: 'красный индикатор на подтверждающем таймфрейме',
  volume: 'объём ниже 0,5 от среднего', rr: 'прибыль к риску после комиссий ниже минимума', bad_quality: 'данных недостаточно', stale: 'расчёт устарел', pattern: 'на последней свече противоположная свечная фигура', no_data: 'нет данных',
};
const whyOf = (code) => WHY[code] || code;
const RULES_HTML = `<details style="margin:6px 0"><summary><b>Как работает анализ и что значит оценка</b> <span class="hint">правила, баллы, причины отказов</span></summary>
<p class="hint"><b>Три шага.</b> 1) Три индикатора: EMA, MACD и RSI на основном таймфрейме должны быть полностью зелёными, на подтверждающем старшем таймфрейме красных быть не должно. 2) Углублённая проверка: ADX, объём, структура рынка (BOS, CHoCH, order block), ближайший встречный уровень поддержки или сопротивления, стоп и тейк в ATR, прибыль к риску после комиссий. 3) Оценка 0–100: в список «допущены» попадают сигналы без отказов и с оценкой не ниже 75. Автоторговля и Telegram используют те же правила и те же таймфреймы.</p>
<p class="hint"><b>Таймфреймы (основной, подтверждение, уточнение входа).</b> Краткосрок: 1h, 4h, 15m (Мосбиржа 10m). Среднесрок: 4h, 1d, 1h. Долгосрок: 1d, 1w, 1M. EMA: краткосрок 9, 21, 50, 200; среднесрок 20, 50, 200; долгосрок 20, 50, 100, 200. Стоп и тейк в ATR: 1,5 и 3, 2 и 4, 3 и 7,5. Минимальная прибыль к риску: 1,5, 1,5, 1,8. Эти значения едины для всех классов активов и не настраиваются, чтобы список, автоторговля и Telegram всегда совпадали.</p>
<p class="hint"><b>Баллы (в сумме 100).</b> EMA 15, MACD 10, RSI 5, подтверждающий таймфрейм 5 (все три зелёные 5, есть жёлтые 2,5), структура 15 (вход у своей зоны) или 10 (по тренду), уровни 10 (встречного уровня нет или он дальше 2 ATR) или 5 (1,5–2 ATR), объём 10 (от 1× к среднему), 5 (0,8–1×), 0 и минус 3 (0,5–0,8×), ADX 8 (25 и выше по направлению) или 3 (20–25), прибыль к риску 8 (минимум + 0,5 и выше) или 4, новости 10 (подтверждают) или 5 (значимых нет), точка входа 4 (на уточняющем нет красных) или 2. Минус 2, если RSI перегрет на уточняющем таймфрейме. Основной таймфрейм зелёный всегда, поэтому он даёт 30 баллов, а различают сигналы остальные факторы. Без значимых новостей максимум 95: отсутствие новостей не считается подтверждением.</p>
<p class="hint"><b>Отказ, а не минус.</b> Если индикатор фиксирует факт против сделки, вход не допускается вне зависимости от оценки: ADX ниже 20 или 25 и выше против сделки, красный индикатор на подтверждающем таймфрейме, красные EMA или MACD (или слабый RSI) на уточняющем, структура не подтверждает, встречный уровень ближе 1,5 ATR, объём ниже 0,5, прибыль к риску ниже минимума, цена ушла от сигнала дальше 0,5 ATR, новости против. Минус или меньше баллов дают риск и неопределённость: слабый объём, перегретый RSI на уточнении, ADX 20–25, жёлтые индикаторы подтверждающего таймфрейма.</p>
<p class="hint"><b>Если актива нет в списке.</b> Либо у ядра нет сигнала (на основном таймфрейме не все три индикатора зелёные), либо сигнал есть, но вход не допущен: такие активы с причиной показаны ниже в блоке «Не допущены к входу». Новости в этом списке пока не учитываются, они подключаются в Telegram и карточке. Это расчётный отбор, а не рекомендация; решение о сделке за вами.</p></details>`;
let cancelled = false, state = null, cdTimer = null;
export let manualOpen = false;

// Результаты автопросмотра попадают сюда, чтобы кнопка «Общий анализ» показывала их сразу, без нового просмотра.
export function feedResults(hz, res, at = Date.now()) {
  if (!state) state = { by: {}, notes: [], hz, filter: 'all', dir: 'all', at: {} };
  if (!state.at) state.at = {};
  state.by[hz] = { results: res.results, rejected: res.rejected || [], stats: res.stats, gate: res.gate }; state.at[hz] = at;
}
export const cachedFor = (hz) => (state && state.by[hz] && state.at && state.at[hz] ? { results: state.by[hz].results, at: state.at[hz] } : null);
const clock = (t) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

export async function universe(note) {
  const fees = await fetch('config/fees.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  const b0 = fees && fees.brokers && fees.brokers[0];
  const stockFee = b0 ? b0.brokerRate + b0.exchangeStock : 0.001;
  const cryptoFee = (fees && fees.crypto && fees.crypto.okx && fees.crypto.okx.spot && fees.crypto.okx.spot.taker) || 0.001;
  // Классы, выключенные галочками «Анализировать», не загружаются вовсе: так просмотр идёт быстрее.
  const ovr = loadOverrides(localStorage), on = (c) => isEnabled(ovr, c);
  // Стиль отбора задаёт пороги суточного оборота (консервативный = прежние 2 млн для крипты, 5 млн для акций, 2 млн для фондов), эшелоны акций выбираются галочками.
  const style = readStyle(localStorage), levels = readLevels(localStorage);
  const list = [], seen = new Set();
  const push = (x, market, fee, load) => { const k = market + ':' + x.id; if (seen.has(k)) return; seen.add(k); list.push({ id: x.id, name: x.name || x.id, market, price: x.price, vol: x.vol, fee, load, level: x.level }); };
  const mx = (tf, id) => (NO_MOEX.has(tf) ? Promise.reject(new Error('tf')) : withTimeout(moex.candles(id, tf), 20000));
  const prev = moex.mode.kind;
  if (on('stock')) try {
    moex.setMode('stocks');
    const st = await moex.stocks(levels);
    st.filter((x) => passLiquid(x, volMin(style, 'stock'))).forEach((x) => push(x, 'stock', stockFee, (tf) => mx(tf, x.id)));
  } catch (e) { note('Акции: ' + e.message); } finally { moex.setMode(prev); }
  if (on('fund')) try { (await moex.funds()).filter((f) => !moex.isMoneyMarket(f) && !f.low && passLiquid(f, volMin(style, 'fund'))).forEach((x) => push(x, 'fund', stockFee, (tf) => mx(tf, x.id))); } catch (e) { note('Фонды: ' + e.message); }
  if (on('metal')) try { (await moex.metals()).forEach((x) => push(x, 'metal', stockFee, (tf) => mx(tf, x.id))); } catch (e) { note('Металлы: ' + e.message); }
  if (on('fx')) FX_BCS.forEach(({ code: c }) => push({ id: c + 'RUB', name: c + '/RUB' }, 'fx', 0.0005, (tf) => (NO_MOEX.has(tf) ? Promise.reject(new Error('tf')) : withTimeout(moex.fx(c, tf).then((r) => r.candles), 25000))));
  if (on('crypto')) try { (await okx.topUsdt(100)).filter((x) => passCrypto(x, volMin(style, 'crypto'))).forEach((x) => push(x, 'crypto', cryptoFee, (tf) => (NO_OKX.has(tf) ? Promise.reject(new Error('tf')) : withTimeout(okx.candles(x.id, tf, 300), 20000)))); } catch (e) { note('Крипта: ' + e.message); }
  return list;
}

// Свечные фигуры: противоположная фигура на последней свече снимает допуск (причина pattern попадает в список недопущенных).
async function withPatterns(results, dropped = []) {
  let mod = null; try { mod = await import('./candles.js'); } catch { /* без свечных фигур */ }
  if (!mod || !mod.scan) return results;
  const keep = [];
  for (const r of results) {
    try {
      const cs = r.main.map((c) => ({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c })), list = cs.length > 8 ? mod.scan(cs) : [];
      r.patterns = list.map((x) => ({ name: x.name, bias: x.bias, ago: cs.length - 1 - x.i }));
      const against = r.patterns.some((p) => p.ago === 0 && ((r.dir === 'long' && p.bias === 'bear') || (r.dir === 'short' && p.bias === 'bull')));
      if (against) { dropped.push({ id: r.id, name: r.name, market: r.market, dir: r.dir, horizon: r.horizon, verdict: r.verdict, strength: r.strength, reason: 'pattern', text: WHY.pattern }); continue; }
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

// Один горизонт: просмотр на ядре (допущенные и недопущенные с причинами), затем фильтр по свечным фигурам и проверка свежести данных.
export async function scanHorizon(assets, hz, { load, quality, isCancelled = () => false, onProgress } = {}) {
  const res = await runCoreScan(assets, hz, { load, concurrency: 6, isCancelled, onProgress });
  const dropped = [], results = await withPatterns(res.results, dropped);
  const gate = gateResults(results, quality, { cryptoCopy: okx.state.sheet, moexCopy: !!(moex.usedSnapshot && moex.usedSnapshot.sheet) });
  return { results: gate.results, rejected: [...res.rejected, ...dropped], stats: res.stats, gate: gate.notes };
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

// Ход просмотра: по каждому классу сколько активов в списке и какие уже просмотрены (у акций в скобках эшелон). Кнопка показывает весь список, по умолчанию видны последние 12.
let feed = null, feedFull = false, feedAt = 0;
function drawFeed() {
  const el = $('ogFeed');
  if (!el || !feed) return;
  const g = feed.groups();
  el.innerHTML = `<div style="margin:6px 0 2px"><b>Этапы анализа каждого актива:</b> ${STEPS.map((s) => esc(s)).join('; ')}.</div>` +
    g.map((x) => `<div style="margin:4px 0"><b>${esc(x.title)}</b>: ${x.done} из ${x.total}${x.done ? ' — ' + esc((feedFull ? x.items : x.items.slice(-12)).join(', ')) : ''}</div>`).join('');
}

async function startAll() {
  cancelled = false; manualOpen = true; feed = null; feedFull = false;
  const notes = [], t0 = Date.now();
  shell(`<h2 style="margin:0 0 8px">Общий анализ: идёт просмотр на трёх горизонтах</h2><div id="ogProg" class="hint">Собираю список активов…</div><div style="height:8px;background:var(--field,#ddd);border-radius:6px;margin:8px 0"><div id="ogBar" style="height:8px;width:0;background:var(--info,#4A6B88);border-radius:6px"></div></div><div id="ogFeed" class="hint" style="max-height:240px;overflow:auto"></div><button class="btn sm ghost" id="ogFeedBtn">Показать весь список</button> <button class="btn sm ghost" id="ogStop">Остановить</button>`);
  $('ogStop').onclick = () => { cancelled = true; $('ogProg').textContent = 'Останавливаю…'; };
  $('ogFeedBtn').onclick = () => { feedFull = !feedFull; $('ogFeedBtn').textContent = feedFull ? 'Свернуть список' : 'Показать весь список'; drawFeed(); };
  okx.state.sheet = false; okx.state.binance = false; if (moex.usedSnapshot) moex.usedSnapshot.sheet = false;
  let assets = [];
  try { assets = await universe((m) => notes.push(m)); } catch (e) { notes.push(e.message); }
  if (!assets.length) { shell(`<h2>Нет данных</h2><p>Не удалось собрать список активов.</p><p class="hint">${notes.map(esc).join('<br>')}</p><button class="btn sm" id="ogBack">Повторить</button> <button class="btn sm ghost" id="ogX">Закрыть</button>`); $('ogBack').onclick = startAll; $('ogX').onclick = close; return; }
  feed = makeFeed(assets); drawFeed();
  const load = makeLoader(), by = {}, quality = await loadQuality();
  for (let i = 0; i < HZ_KEYS.length && !cancelled; i++) {
    const hz = HZ_KEYS[i];
    feed.reset();
    const res = await scanHorizon(assets, hz, {
      load, quality, isCancelled: () => cancelled,
      onProgress: (s) => {
        const p = $('ogProg'), bar = $('ogBar'); if (!p) return;
        const el = (Date.now() - t0) / 1000, part = (i + s.done / s.total) / HZ_KEYS.length, eta = part > 0.02 ? Math.round((el / part) * (1 - part)) : 0;
        p.textContent = `Горизонт ${i + 1} из 3, ${HZ[hz].label.toLowerCase()}: просмотрено ${s.done} из ${s.total}, допущено ${s.passed}, не допущено ${s.rejected || 0}, без данных ${s.noData}. Сейчас: ${s.current}. Осталось примерно ${eta} с.`;
        bar.style.width = Math.round(part * 100) + '%';
        if (feed) { feed.note(s.current); const t = Date.now(); if (t - feedAt > 200) { feedAt = t; drawFeed(); } }
      },
    });
    if (!$('ogOv')) return;
    by[hz] = { results: res.results, rejected: res.rejected, stats: res.stats, gate: res.gate };
  }
  if (!$('ogOv')) return;
  const first = HZ_KEYS.find((k) => by[k] && by[k].results.length) || HZ_KEYS.find((k) => by[k]) || 'mid';
  state = { by, notes, hz: first, filter: 'all', dir: 'all', at: Object.fromEntries(HZ_KEYS.filter((k) => by[k]).map((k) => [k, Date.now()])), counts: classCounts(assets), style: readStyle(localStorage) };
  if (!state.by[first]) { shell(`<h2>Просмотр остановлен</h2><p class="hint">Результатов пока нет.</p><button class="btn sm" id="ogBack">Запустить снова</button> <button class="btn sm ghost" id="ogX">Закрыть</button>`); $('ogBack').onclick = startAll; $('ogX').onclick = close; return; }
  showResults();
  window.dispatchEvent(new CustomEvent('ig-og-results', { detail: { by } }));
}

function showResults() {
  const hz = state.hz, cur = state.by[hz] || { results: [], rejected: [], stats: { done: 0, total: 0, noData: 0 }, gate: [] }, results = cur.results, stats = cur.stats, notes = state.notes, gate = cur.gate;
  // Карточка актива и расчёт на сумму ищут запись в lastRun: там всегда результаты выбранного горизонта.
  lastRun.results = results.slice(); lastRun.horizon = hz;
  const same = (r) => (state.filter === 'all' || r.market === state.filter) && (state.dir === 'all' || r.dir === state.dir);
  const rows = results.filter(same), rej = (cur.rejected || []).filter(same);
  const dots = (l) => ['macd', 'ema', 'rsi'].map((k) => `<i class="dot ${esc(l[k])}"></i>`).join('');
  const markets = ['all', ...new Set([...results, ...(cur.rejected || [])].map((r) => r.market))];
  const tabs = HZ_KEYS.map((k) => `<button data-hz="${k}" class="${k === hz ? 'on' : ''}">${esc(HZ[k].label)}: ${state.by[k] ? state.by[k].results.length : '—'}</button>`).join('');
  const w = loadWatch(localStorage), ovr = loadOverrides(localStorage), sp = horizonSpec('crypto', hz);
  const stale = state.stale ? STALE : '';
  const countsText = state.counts ? ' Активов в списке: ' + CLASS_ORDER.filter((c) => state.counts[c]).map((c) => CLASS_TITLE[c] + ' ' + state.counts[c]).join(', ') + '. Стиль отбора: ' + STYLES[state.style || 'conservative'].label.toLowerCase() + '.' : '';
  const classes = `<div id="ogC" style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin:6px 0"><span class="hint" style="margin:0">Анализировать:</span>${Object.entries(CLASSES).filter(([c]) => c !== 'bond').map(([c, n]) => `<label style="display:inline-flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-c="${c}"${isEnabled(ovr, c) ? ' checked' : ''}> ${esc(n)}</label>`).join('')}</div>${RULES_HTML}`;
  const watch = `<div id="ogW" style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin:6px 0"><span class="hint" style="margin:0">Следить каждые 30 минут:</span>${HZ_KEYS.map((k) => `<label style="display:inline-flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-w="${k}"${w[k] ? ' checked' : ''}> ${esc(HZ[k].label)} <span class="hint" data-cd="${k}" style="margin:0"></span></label>`).join('')}</div><p class="hint" style="margin:0 0 6px">Отмеченные горизонты пересматриваются сами раз в 30 минут, пока страница открыта. При новом совпадении звучит сигнал (если включён звук 🔔), а на кнопке «Общий анализ» показано число актуальных сделок. Нажатие на кнопку открывает уже найденное и ничего не пересматривает: новый просмотр запускает только «Просканировать заново».</p>`;
  const cnt = {};
  for (const r of rej) cnt[r.reason] = (cnt[r.reason] || 0) + 1;
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${esc(whyOf(k))}: ${n}`).join('; ');
  const rejHtml = rej.length ? `<details style="margin:8px 0"><summary><b>Не допущены к входу: ${rej.length}</b> <span class="hint">${top ? 'чаще всего мешает: ' + top : ''}</span></summary><div class="scroll"><table id="ogR"><tr><th>Актив</th><th>Рынок</th><th>Напр.</th><th>Сила ядра</th><th>Что мешает</th></tr>${rej.slice(0, 80).map((r) => `<tr><td><b>${esc(r.name)}</b></td><td>${MARKET[r.market] || esc(r.market)}</td><td>${r.dir === 'long' ? 'Long' : 'Short'}</td><td>${Number.isFinite(r.strength) ? r.strength : '—'}</td><td>${esc(r.text || whyOf(r.reason))}</td></tr>`).join('')}</table></div>${rej.length > 80 ? '<p class="hint">Показаны первые 80.</p>' : ''}</details>` : '';
  shell(`<div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Общий анализ: ${esc(HZ[hz].label.toLowerCase())}, допущено ${rows.length}</h2><div><button class="mini" id="ogAgain">Просканировать заново</button> <button class="mini" id="ogX">Закрыть</button></div></div>
  <div class="seg" id="ogH" style="margin:8px 0">${tabs}</div>${stale}${classes}${watch}
  <p class="hint">${esc(HZ[hz].note)}. Стоп и цель ${sp.stopK} и ${sp.tpK} ATR, минимальная прибыль к риску после комиссий ${sp.minRR}, оценка для допуска не ниже 75. Результаты на ${state.at && state.at[hz] ? clock(state.at[hz]) : '—'}. Просмотрено ${stats.done} из ${stats.total}${stats.cancelled ? ' (остановлено)' : ''}, допущено ${stats.passed ?? results.length}, не допущено ${(cur.rejected || []).length}, без данных ${stats.noData}.${countsText}${notes.length ? ' Не загрузилось: ' + notes.map(esc).join('; ') + '.' : ''}</p>
  ${gate && gate.length ? `<p class="hint"><b>Свежесть данных.</b> ${gate.map(esc).join(' ')}</p>` : ''}
  <div class="seg" id="ogF">${markets.map((m) => `<button data-m="${m}" class="${m === state.filter ? 'on' : ''}">${m === 'all' ? 'Все рынки' : MARKET[m]}</button>`).join('')}</div>
  <div class="seg" id="ogDir" style="margin-top:6px">${[['all', 'Long и Short'], ['long', 'Только Long'], ['short', 'Только Short']].map(([d, t]) => `<button data-d="${d}" class="${d === state.dir ? 'on' : ''}">${t}</button>`).join('')}</div>
  ${rows.length ? `<div class="scroll"><table id="ogT"><tr><th>Актив</th><th>Рынок</th><th>Напр.</th><th>Цена</th><th>Оценка</th><th>Светофор</th><th>ATR, %</th><th>Стоп</th><th>Цель</th><th>R:R чистый</th></tr>${rows.map((r) => `<tr data-i="${results.indexOf(r)}" style="cursor:pointer"><td><b>${esc(r.name)}</b></td><td>${MARKET[r.market]}</td><td>${r.dir === 'long' ? 'Long' : 'Short' + (r.needMargin ? ' (маржа)' : '')}</td><td>${px(r.price)}</td><td>${nf(r.score100, 0)}<br><small>${esc(r.scoreLabel || '')}</small></td><td>${dots(r.lights)}</td><td>${nf(r.atrPct, 2)}</td><td>${px(r.stop)}</td><td>${px(r.tp)}</td><td>${nf(r.rr, 2)}</td></tr>`).join('')}</table></div>` : '<p>Сейчас нет активов, которые проходят все проверки на этом горизонте. Это нормальный результат: рынок не всегда даёт чёткие входы. Что мешало, смотрите ниже в блоке «Не допущены к входу».</p>'}
  ${rejHtml}<div id="ogD"></div>${panelHtml()}<p class="hint">Нажмите на строку, чтобы открыть карточку. Оценка 0–100 внутренний балл, а не вероятность. Результат не гарантирует прибыль и не является инвестиционной рекомендацией.</p>`);
  $('ogX').onclick = close; $('ogAgain').onclick = startAll;
  $('ogC').onchange = (e) => { const c = e.target.dataset && e.target.dataset.c; if (!c) return; setEnabled(localStorage, c, e.target.checked); window.dispatchEvent(new CustomEvent('ig-profiles', { detail: { cls: c } })); };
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

// Изменение набора классов делает показанный список устаревшим: об этом сообщается, пересчёт запускается кнопкой.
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
