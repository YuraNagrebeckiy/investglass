import { evaluate, PRESETS } from './engine/signal.js';
import { riskPlan } from './engine/risk.js';
import { ema } from './engine/indicators.js';
import { corrByTime } from './engine/stats.js';
import { analyzeHorizon } from './engine/analyzer.js';
import { feed, classFrom, loadTfs } from './feed.js';
import { analyzeRow, toEval } from './coreeval.js';
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import * as journal from './journal.js';
import { esc } from './util/esc.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const num = (id) => parseFloat($(id).value) || 0;
const fx = (x) => (Number.isFinite(x) ? (Math.abs(x) >= 100 ? x.toFixed(2) : Math.abs(x) >= 1 ? x.toFixed(3) : x.toPrecision(4)) : '—');

// hz: горизонт анализа (short, mid, long), fee: комиссия для расчёта прибыли к риску в ядре.
const S = { market: 'crypto', mode: 'trend', view: 'long', hz: 'mid', fee: 0.001, list: [], favs: new Set(store('ig_favs', [])), sound: false, fees: null, cur: null };
const P = {
  crypto: { tfs: ['4h', '1d'], detail: ['1h', '4h', '1d'], list: () => okx.topUsdt(100), candles: okx.candles, cur: '$', pool: 4, gap: 450 },
  stocks: { tfs: ['1d'], detail: ['1h', '1d', '1w'], list: moex.stocks, candles: (id, tf) => moex.candles(id, tf), cur: '₽', pool: 5, gap: 120 },
};
const preset = () => ({ ...PRESETS[S.market], rsiMode: S.mode });
const key = (a) => S.market + ':' + a.id;

// Ядро считает режим «тренд». Режим «возврат к среднему» остаётся на прежнем алгоритме и горизонтов не имеет.
const useCore = () => S.mode !== 'reversion';
const kindNow = () => { const on = document.querySelector('#mkt .on'); return (on && on.dataset.kind) || ''; };
const clsNow = () => classFrom(S.market, kindNow());
const HZN = { short: 'краткосрочный', mid: 'среднесрочный', long: 'долгосрочный' };
const VL = { STRONG_LONG: 'STRONG LONG', LONG: 'LONG', WAIT: 'WAIT', SHORT: 'SHORT', STRONG_SHORT: 'STRONG SHORT', NO_TRADE: 'NO TRADE' };
const QL = { ok: 'достаточно', limited: 'ограничено', insufficient: 'недостаточно', unsupported: 'не поддерживается' };
// Свечи, нужные для выбранного горизонта. Дневные свечи грузятся всегда: по ним считаются связи между активами.
const needTfs = () => (useCore() ? [...new Set([...loadTfs(clsNow(), S.hz), '1d'])] : P[S.market].tfs);

const HINTS = {
  crypto: { BTC: 'Потоки в биржевые ETF, ставка ФРС и индекс доллара, динамика Nasdaq, funding и открытый интерес.', ETH: 'Динамика BTC и пары ETH/BTC, потоки в ETH-ETF, комиссии сети, обновления протокола.', default: 'Корреляция с BTC (бета обычно выше 1), разблокировки токенов, листинги и делистинги, ликвидность и объём за 24 часа.' },
  stocks: { banks: 'Ключевая ставка ЦБ (заседание 18.12), качество кредитов, отчётность МСФО, дивиденды.', oil: 'Нефть Brent и Urals, курс USD/RUB, налоги на добычу, санкции, дивидендная политика.', metals: 'Цены на металлы, курс рубля, экспорт и пошлины, налоговая нагрузка.', default: 'Отчётность, дивидендная отсечка, ключевая ставка, индекс IMOEX, курс USD/RUB.' },
};
const SECTOR = { SBER: 'banks', VTBR: 'banks', T: 'banks', CBOM: 'banks', LKOH: 'oil', ROSN: 'oil', TATN: 'oil', SNGS: 'oil', GAZP: 'oil', NVTK: 'oil', GMKN: 'metals', CHMF: 'metals', NLMK: 'metals', MAGN: 'metals', PLZL: 'metals', ALRS: 'metals' };
const hint = (a) => (S.market === 'crypto' ? HINTS.crypto[a.name] || HINTS.crypto.default : HINTS.stocks[SECTOR[a.id]] || HINTS.stocks.default);

function beep(f = 880) {
  if (!S.sound) return;
  const c = (beep.ctx ||= new (window.AudioContext || window.webkitAudioContext)());
  const o = c.createOscillator(), g = c.createGain();
  o.frequency.value = f; g.gain.value = 0.15; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.25);
}

function analyze(a) {
  if (useCore()) {
    const { res, core } = analyzeRow({ cls: a.cls, id: a.id, byTf: a.byTf, meta: a.meta || {}, hz: S.hz, fee: S.fee });
    a.res = res; a.core = core;
    return;
  }
  const only = {};
  for (const tf of P[S.market].tfs) if (a.byTf[tf]) only[tf] = a.byTf[tf];
  const d1 = only['1d'] || Object.values(only)[0];
  if (!d1 || d1.length < 40) { a.res = null; return; }
  const p = preset();
  const long = evaluate(only, 'long', 'mid', p), short = evaluate(only, 'short', 'mid', p);
  const det = long.detail['1d'] || Object.values(long.detail)[0];
  a.res = { long, short, rsi: det?.rsiValue, atrPct: (long.atr / long.price) * 100 };
}

const tip = (ev) => (ev.verdict ? `${VL[ev.verdict] || ev.verdict}, сила ${ev.strength}/100, данные: ${QL[ev.quality] || ''}` : '');
const dots = (ev) => ['macd', 'ema', 'rsi'].map((k) => `<i class="dot ${ev.indicators[k]}" title="${k.toUpperCase()}"></i>`).join('') + `<b class="badge ${ev.overall}" title="${esc(tip(ev))}">${{ green: 'вход', yellow: 'ждать', red: 'нет' }[ev.overall]}</b>`;
const rank = (ev) => ({ green: 2, yellow: 1, red: 0 }[ev.overall] * 10 + (ev.consensus ?? -1));

function render() {
  const rows = S.list.filter((a) => a.res);
  let v = rows;
  if (S.view === 'long') v = [...rows].sort((a, b) => rank(b.res.long) - rank(a.res.long)).slice(0, 30);
  else if (S.view === 'short') v = [...rows].sort((a, b) => rank(b.res.short) - rank(a.res.short)).slice(0, 30);
  else if (S.view === 'fav') v = S.list.filter((a) => S.favs.has(key(a)));
  $('scanTbl').innerHTML = '<tr><th></th><th>Актив</th><th>Цена</th><th>24ч %</th><th>RSI</th><th>ATR %</th><th>Long</th><th>Short</th></tr>' +
    v.map((a) => `<tr data-id="${esc(a.id)}"><td><button class="star ${S.favs.has(key(a)) ? 'on' : ''}" data-fav="${esc(a.id)}">★</button></td><td>${esc(a.name)}</td><td>${fx(a.price)}</td><td class="${a.chg24 >= 0 ? 'good' : 'bad'}">${(a.chg24 || 0).toFixed(2)}</td><td>${a.res ? fx(a.res.rsi) : '—'}</td><td>${a.res ? a.res.atrPct.toFixed(2) : '—'}</td><td>${a.res ? dots(a.res.long) : ''}</td><td>${a.res ? dots(a.res.short) : ''}</td></tr>`).join('');
}

// Загрузка одного таймфрейма: в режиме ядра через общую загрузку (кэш, 4h Мосбиржи из часовых), иначе прежним способом.
async function loadTf(a, tf, C) {
  if (useCore()) {
    const r = await feed.candles(a.cls, a.id, tf);
    a.byTf[tf] = r.candles;
    if (r.closeOnly) (a.meta ||= {})[tf] = { closeOnly: true };
  } else a.byTf[tf] = await C.candles(a.id, tf);
}

// opts.reuse: список уже загружен, нужно только догрузить недостающие свечи (смена горизонта или режима).
async function scan(opts = {}) {
  const C = P[S.market], reuse = opts.reuse === true && S.list.length > 0;
  $('scanBtn').disabled = true;
  if (!reuse) {
    $('prog').textContent = 'Загружаю список…';
    try { S.list = await C.list(); } catch (e) { $('prog').textContent = 'Не удалось загрузить список: ' + e.message; $('scanBtn').disabled = false; return; }
  }
  const cls = clsNow(), tfs = needTfs();
  try { S.fee = await feed.feeFor(cls); } catch { S.fee = 0.001; }
  for (const a of S.list) { a.cls = cls; a.byTf = reuse ? a.byTf || {} : {}; }
  const total = S.list.reduce((s, a) => s + tfs.filter((tf) => !a.byTf[tf]).length, 0);
  let done = 0, fail = 0;
  const queue = [...S.list];
  const worker = async () => {
    while (queue.length) {
      const a = queue.shift();
      for (const tf of tfs) {
        if (a.byTf[tf]) continue;
        try { await loadTf(a, tf, C); } catch { fail++; }
        $('prog').textContent = `Анализ ${++done} из ${total}` + (fail ? `, ошибок: ${fail}` : '');
        await sleep(C.gap);
      }
      analyze(a);
      if (done % 10 === 0) render();
    }
  };
  await Promise.all(Array.from({ length: C.pool }, worker));
  render(); $('scanBtn').disabled = false;
  const none = S.list.filter((a) => !a.res).length;
  $('prog').textContent = `Готово: ${S.list.filter((a) => a.res).length} активов, ошибок: ${fail}. ` +
    (none ? `Без оценки из-за нехватки данных: ${none}. ` : '') +
    (useCore() ? `Горизонт: ${HZN[S.hz]}. ` : 'Режим возврата к среднему считается прежним алгоритмом, горизонты не применяются. ') +
    (S.market === 'stocks' ? 'Котировки MOEX бесплатно идут с задержкой около 15 минут.' : '');
  const g = S.list.filter((a) => a.res && a.res.long.overall === 'green').length;
  if (g) beep(660);
}

async function ensureLib() {
  if (window.LightweightCharts) return;
  await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}

function stopLive() { (S.stops || []).forEach((f) => f()); S.stops = []; clearInterval(S.timer); }

// Оценка для окна актива: в режиме ядра тот же расчёт, что у списка, по свечам окна; null, если данных не хватает.
function evalCur() {
  const { a, dir } = S.cur;
  if (!useCore()) return evaluate(a.full, dir, 'mid', preset());
  const r = analyzeHorizon({ market: a.cls, id: a.id, byTf: a.cbt, meta: a.cmeta, hz: S.hz, now: Date.now(), fee: S.fee });
  S.cur.core = r;
  return toEval(r, dir);
}

function feeRate() {
  const f = S.fees;
  if (S.market === 'crypto') {
    const ex = f.crypto[($('pEx') || {}).value || 'okx'] || f.crypto.okx;
    return ex[$('pInst').value][$('pOrd').value];
  }
  const b = f.brokers.find((x) => x.id === $('pBrk').value);
  return b.brokerRate + b.exchangeStock;
}

function refresh() {
  const { a, dir } = S.cur, C = P[S.market];
  const ev = evalCur(), last = a.full[S.cur.tf].at(-1);
  if (!ev) {
    const why = ((S.cur.core && S.cur.core.quality && S.cur.core.quality.reasons) || []).map((r) => `<li>${esc(r)}</li>`).join('');
    $('shLights').innerHTML = `<div class="verdict red">Нет оценки: данных недостаточно</div>${why ? '<ul class="why">' + why + '</ul>' : ''}`;
    $('shPlan').innerHTML = '';
    S.cur.last = null; S.cur.prev = null;
    return;
  }
  const rows = Object.entries(ev.detail).map(([tf, L]) => `<tr><td>${esc(tf)}</td><td><i class="dot ${L.macd}"></i></td><td><i class="dot ${L.ema}"></i></td><td><i class="dot ${L.rsi}"></i> ${fx(L.rsiValue)}</td><td>${fx(L.atr)}</td></tr>`).join('');
  const crypto = S.market === 'crypto';
  const plan = riskPlan({ direction: dir, entry: last.c, atr: ev.atr, equity: num('pEq'), riskPct: num('pRisk'), stopK: num('pStop'), tpK: num('pTp'), leverage: crypto ? num('pLev') || 1 : 1, feeRate: feeRate(), instrument: crypto ? $('pInst').value : 'spot', fundingRate8h: crypto ? S.fees.crypto.okx.fundingRate8h : 0, borrowDaily: crypto ? S.fees.crypto.okx.borrowDailyUSDT : 0, holdHours: num('pHold') });
  const atrPct = (ev.atr / last.c) * 100;
  const reasons = [];
  for (const k of ['macd', 'ema', 'rsi']) if (ev.indicators[k] !== 'green') reasons.push(`${k.toUpperCase()}: ${ev.indicators[k] === 'red' ? 'против сделки' : 'нет подтверждения'}`);
  if (plan.rrNet < 1.5) reasons.push(`R:R после затрат ${plan.rrNet.toFixed(2)} < 1.5`);
  if (atrPct < 0.2 || atrPct > 15) reasons.push(`ATR ${atrPct.toFixed(2)}% вне рабочего диапазона`);
  let verdict = ev.overall;
  if (verdict === 'green' && reasons.length) verdict = 'yellow';
  const txt = { green: 'Зелёный: условия для входа выполнены', yellow: 'Жёлтый: не торопиться', red: 'Красный: не лезть' }[verdict];
  const coreNote = ev.verdict
    ? `<p class="hint">Ядро ${esc(ev.core || '')}, ${esc(HZN[S.hz])} горизонт, основной таймфрейм ${esc(ev.primaryTf)}: ${esc(VL[ev.verdict] || ev.verdict)}, сила ${ev.strength}/100 (согласие индикаторов, не вероятность прибыли). Данные: ${esc(QL[ev.quality] || '')}.</p>${(ev.qualityReasons || []).length ? '<ul class="why">' + ev.qualityReasons.map((r) => `<li>${esc(r)}</li>`).join('') + '</ul>' : ''}`
    : '';
  $('shLights').innerHTML = `<div class="verdict ${verdict}">${txt}</div><table class="mini-t"><tr><th>ТФ</th><th>MACD</th><th>EMA</th><th>RSI</th><th>ATR</th></tr>${rows}</table>${reasons.length ? '<ul class="why">' + reasons.map((r) => `<li>${esc(r)}</li>`).join('') + '</ul>' : ''}${coreNote}`;
  const items = [['Вход', fx(last.c)], ['Стоп', fx(plan.stop)], ['Тейк', fx(plan.tp)], ['Объём', fx(plan.qty)], ['Позиция, ' + C.cur, fx(plan.notional)], ['Убыток по стопу', fx(plan.lossNet)], ['Прибыль по тейку', fx(plan.rewardNet)], ['R:R после затрат', plan.rrNet.toFixed(2)], ['Безубыток', fx(plan.breakeven)]];
  $('shPlan').innerHTML = items.map(([t, v]) => `<div class="k"><small>${esc(t)}</small><b>${v}</b></div>`).join('') + (plan.capped ? '<p class="warn">Размер ограничен капиталом и плечом.</p>' : '');
  S.cur.last = { ev, plan, verdict, price: last.c };
  if (S.cur.prev && S.cur.prev !== 'green' && verdict === 'green') beep(990);
  S.cur.prev = verdict;
}

function drawChart() {
  const { a, tf } = S.cur, el = $('shChart');
  el.innerHTML = '';
  const LW = window.LightweightCharts;
  const chart = LW.createChart(el, { height: 340, layout: { background: { color: 'transparent' }, textColor: css('--txt') }, grid: { vertLines: { color: css('--grid') }, horzLines: { color: css('--grid') } }, timeScale: { timeVisible: true }, rightPriceScale: { borderColor: css('--grid') } });
  const cs = chart.addCandlestickSeries({ upColor: '#16a34a', downColor: '#dc2626', borderVisible: false, wickUpColor: '#16a34a', wickDownColor: '#dc2626' });
  const data = a.full[tf]; cs.setData(data.map((c) => ({ time: c.t, open: c.o, high: c.h, low: c.l, close: c.c })));
  const lines = [[20, '#2563eb'], [50, '#f59e0b']].map(([n, col]) => { const s = chart.addLineSeries({ color: col, lineWidth: 1, priceLineVisible: false }); const e = ema(data.map((c) => c.c), n); s.setData(data.map((c, i) => ({ time: c.t, value: e[i] })).filter((x) => Number.isFinite(x.value))); return s; });
  S.cur.chart = chart; S.cur.cs = cs; S.cur.lines = lines;
  chart.timeScale().fitContent();
}

function startLive() {
  stopLive();
  const { a } = S.cur, C = P[S.market];
  if (S.market === 'crypto') {
    S.stops = C.detail.map((tf) => okx.live(a.id, tf, (c) => {
      const arr = a.full[tf], l = arr.at(-1);
      if (l.t === c.t) arr[arr.length - 1] = c; else arr.push(c);
      if (tf === S.cur.tf) S.cur.cs.update({ time: c.t, open: c.o, high: c.h, low: c.l, close: c.c });
      if (!S.cur.busy) { S.cur.busy = true; setTimeout(() => { S.cur.busy = false; refresh(); }, 1000); }
    }));
    $('shLive').textContent = 'Онлайн: OKX WebSocket';
  } else {
    S.timer = setInterval(async () => {
      try {
        if (useCore()) {
          for (const tf of ['1h', '1d']) { const r = await feed.candles(a.cls, a.id, tf, { fresh: true }); a.cbt[tf] = r.candles; a.full[tf] = r.candles; }
        } else { a.full['1h'] = await C.candles(a.id, '1h'); a.full['1d'] = await C.candles(a.id, '1d'); }
        refresh(); drawChart();
      } catch { /* skip */ }
    }, 30000);
    $('shLive').textContent = 'Обновление каждые 30 с, задержка котировок MOEX около 15 мин';
  }
}

async function related(a) {
  const el = $('shRel');
  try {
    const mine = a.byTf?.['1d'] || a.full['1d'];
    const bench = S.market === 'crypto' ? (S.list.find((x) => x.id === 'BTC-USDT')?.byTf?.['1d'] || await okx.candles('BTC-USDT', '1d')) : await moex.benchmark();
    const rows = S.list.filter((x) => x.id !== a.id && x.byTf?.['1d']).map((x) => ({ n: x.name, c: corrByTime(mine, x.byTf['1d']) })).filter((x) => Number.isFinite(x.c)).sort((p, q) => q.c - p.c);
    const cb = corrByTime(mine, bench);
    el.innerHTML = `<p>С ${S.market === 'crypto' ? 'BTC' : 'индексом IMOEX'}: <b>${fx(cb)}</b> (дневные доходности)</p>` + (rows.length ? `<p>Движутся вместе: ${rows.slice(0, 3).map((x) => `${esc(x.n)} ${x.c.toFixed(2)}`).join(', ')}</p><p>Противоположно: ${rows.slice(-2).map((x) => `${esc(x.n)} ${x.c.toFixed(2)}`).join(', ')}</p>` : '<p class="hint">Запустите «Проанализировать всё», чтобы увидеть связи с другими активами.</p>');
  } catch { el.innerHTML = '<p class="hint">Не удалось посчитать связи.</p>'; }
}

async function openSheet(a) {
  const C = P[S.market], sh = $('sheet');
  sh.hidden = false; sh.innerHTML = '<div class="panel"><p>Загрузка…</p></div>';
  a.full = {}; a.cbt = {}; a.cmeta = {}; a.cls = a.cls || clsNow();
  try {
    if (useCore()) {
      // Окно и ядро работают с одними и теми же массивами свечей: онлайн-обновления графика попадают и в расчёт.
      for (const tf of new Set([...C.detail, ...loadTfs(a.cls, S.hz)])) {
        const r = await feed.candles(a.cls, a.id, tf);
        a.cbt[tf] = r.candles;
        if (r.closeOnly) a.cmeta[tf] = { closeOnly: true };
      }
      for (const tf of C.detail) a.full[tf] = a.cbt[tf];
    } else for (const tf of C.detail) a.full[tf] = await C.candles(a.id, tf);
    await ensureLib();
  } catch (e) { sh.innerHTML = `<div class="panel"><p>Ошибка загрузки: ${esc(e.message)}</p><button class="btn" id="shClose">Закрыть</button></div>`; $('shClose').onclick = closeSheet; return; }
  S.cur = { a, dir: 'long', tf: S.market === 'crypto' ? '1h' : '1d', prev: null };
  const crypto = S.market === 'crypto';
  const exOpts = crypto && S.fees ? Object.entries(S.fees.crypto).map(([k, v]) => `<option value="${esc(k)}">${esc(v.name || k)}</option>`).join('') : '<option value="okx">OKX</option>';
  const brk = !crypto ? `<label>Брокер<select id="pBrk">${S.fees.brokers.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label>` : `<label>Биржа (комиссии)<select id="pEx">${exOpts}</select></label><div class="two"><label>Рынок<select id="pInst"><option value="spot">Спот / маржа</option><option value="swap">Своп</option></select></label><label>Заявка<select id="pOrd"><option value="taker">Taker</option><option value="maker">Maker</option></select></label></div><label>Плечо<input id="pLev" type="number" value="1" step="0.5"></label>`;
  const links = (crypto ? [[`Google News`, `https://news.google.com/search?q=${encodeURIComponent(a.name)}%20crypto`], [`Торговля на OKX`, `https://www.okx.com/trade-spot/${encodeURIComponent(String(a.id).toLowerCase())}`]] : [[`Форум smart-lab`, `https://smart-lab.ru/forum/${encodeURIComponent(a.id)}/`], [`Карточка MOEX`, `https://www.moex.com/ru/issue.aspx?code=${encodeURIComponent(a.id)}`], [`Google News`, `https://news.google.com/search?q=${encodeURIComponent(a.name + ' акции')}&hl=ru`]]).map(([t, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join('');
  sh.innerHTML = `<div class="panel"><div class="sh-head"><div><h2>${esc(a.name)} <small>${fx(a.price)} ${C.cur}</small></h2><span id="shLive" class="hint"></span></div><div><button class="star ${S.favs.has(key(a)) ? 'on' : ''}" id="shFav">★</button><button class="mini" id="shClose">Закрыть</button></div></div>
  <div class="sh-grid"><div>
   <div class="seg" id="shDir"><button data-d="long" class="on">Long</button><button data-d="short">Short</button></div>
   <div class="seg" id="shTf">${C.detail.map((t) => `<button data-t="${t}" class="${t === S.cur.tf ? 'on' : ''}">${t}</button>`).join('')}</div>
   <div id="shChart"></div><p class="hint">Графики: <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noopener">TradingView Lightweight Charts™</a>. EMA 20 синяя, EMA 50 жёлтая.</p>
   <div id="shLights"></div>
   <h3>Риск-менеджмент</h3>
   <div class="two"><label>Капитал, ${C.cur}<input id="pEq" type="number" value="${crypto ? 1600 : 200000}"></label><label>Риск, %<input id="pRisk" type="number" step="0.1" value="1"></label></div>
   <div class="two"><label>Стоп, ×ATR<input id="pStop" type="number" step="0.1" value="2"></label><label>Тейк, ×ATR<input id="pTp" type="number" step="0.1" value="3"></label></div>
   <div class="two">${brk}<label>Держать, ч<input id="pHold" type="number" value="48"></label></div>
   <div id="shPlan" class="kpis"></div>
   <div class="row"><button class="btn" id="shEnter">Записать вход в журнал</button><button class="btn ghost" id="shSnd">${S.sound ? 'Звук: вкл' : 'Звук: выкл'}</button></div>
  </div><aside><h3>На что смотреть</h3><p>${hint(a)}</p><h3>Связи</h3><div id="shRel"><p class="hint">Считаю…</p></div>
   <h3>Новости</h3><ul class="links">${links}</ul><p class="hint">Автоматическая лента новостей появится на следующем этапе.</p></aside></div></div>`;
  $('shClose').onclick = closeSheet;
  $('shFav').onclick = () => { toggleFav(a); $('shFav').classList.toggle('on'); };
  $('shDir').onclick = (e) => { const d = e.target.dataset.d; if (!d) return; S.cur.dir = d; S.cur.prev = null; [...$('shDir').children].forEach((b) => b.classList.toggle('on', b.dataset.d === d)); refresh(); };
  $('shTf').onclick = (e) => { const t = e.target.dataset.t; if (!t) return; S.cur.tf = t; [...$('shTf').children].forEach((b) => b.classList.toggle('on', b.dataset.t === t)); drawChart(); refresh(); };
  sh.querySelectorAll('input,select').forEach((i) => i.addEventListener('input', refresh));
  $('shSnd').onclick = () => { S.sound = !S.sound; $('shSnd').textContent = S.sound ? 'Звук: вкл' : 'Звук: выкл'; $('sndBtn').textContent = $('shSnd').textContent; beep(); };
  $('shEnter').onclick = () => {
    if (!S.cur.last) return;
    const { ev, plan, verdict, price } = S.cur.last;
    journal.add({ market: S.market, symbol: a.id, dir: S.cur.dir, price, stop: plan.stop, tp: plan.tp, qty: plan.qty, mode: S.mode, consensus: ev.consensus, verdict, lights: { ...ev.indicators, overall: ev.overall }, perTf: ev.detail, plan, equity: num('pEq'), riskPct: num('pRisk'), exchange: ($('pEx') || {}).value, inst: ($('pInst') || {}).value, ord: ($('pOrd') || {}).value, broker: ($('pBrk') || {}).value, lev: crypto ? num('pLev') || 1 : 1 });
    journal.render($('jTbl')); $('shEnter').textContent = 'Записано в журнал';
  };
  drawChart(); refresh(); startLive(); related(a);
}

function closeSheet() { stopLive(); $('sheet').hidden = true; $('sheet').innerHTML = ''; S.cur = null; }
function toggleFav(a) { const k = key(a); S.favs.has(k) ? S.favs.delete(k) : S.favs.add(k); localStorage.setItem('ig_favs', JSON.stringify([...S.favs])); render(); }

// Переключатель горизонта рядом с переключателем «Long, Short, избранное». Смена горизонта догружает недостающие свечи без повторной загрузки списка.
function hzSwitch() {
  const v = $('view');
  if (!v || $('hzSeg')) return;
  const seg = document.createElement('div');
  seg.className = 'seg'; seg.id = 'hzSeg'; seg.title = 'Горизонт анализа';
  seg.innerHTML = '<button data-h="short">Краткосрочно</button><button data-h="mid" class="on">Среднесрочно</button><button data-h="long">Долгосрочно</button>';
  v.insertAdjacentElement('afterend', seg);
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || $('scanBtn').disabled) return;
    S.hz = b.dataset.h;
    [...seg.children].forEach((x) => x.classList.toggle('on', x === b));
    if (S.list.some((a) => a.byTf)) scan({ reuse: true }); else render();
  });
}

function init() {
  const seg = (id, fn) => $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; [...$(id).children].forEach((x) => x.classList.toggle('on', x === b)); fn(b); });
  seg('mkt', (b) => { S.market = b.dataset.m; S.list = []; render(); $('prog').textContent = 'Нажмите «Проанализировать всё».'; });
  seg('view', (b) => { S.view = b.dataset.v; render(); });
  hzSwitch();
  $('mode').onchange = () => { S.mode = $('mode').value; if (S.list.some((a) => a.byTf) && !$('scanBtn').disabled) scan({ reuse: true }); else render(); };
  $('scanBtn').onclick = () => scan();
  $('sndBtn').onclick = () => { S.sound = !S.sound; $('sndBtn').textContent = S.sound ? 'Звук: вкл' : 'Звук: выкл'; beep(); };
  $('scanTbl').addEventListener('click', (e) => {
    const f = e.target.closest('[data-fav]');
    const a = S.list.find((x) => x.id === (f ? f.dataset.fav : e.target.closest('tr')?.dataset.id));
    if (!a) return;
    f ? toggleFav(a) : openSheet(a);
  });
  $('jTbl').addEventListener('click', (e) => {
    const id = +e.target.dataset.close; if (!id) return;
    const exit = parseFloat(prompt('Цена выхода?')); if (!exit) return;
    journal.close(id, exit, prompt('Заметка к сделке (что сработало, что нет):') || '', null);
    journal.render($('jTbl'));
  });
  $('jCsv').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + journal.toCSV()], { type: 'text/csv' })); a.download = 'journal.csv'; a.click(); };
  window.addEventListener('themechange', () => S.cur && S.cur.chart && drawChart());
  journal.render($('jTbl'));
  fetch('config/fees.json').then((r) => r.json()).then((f) => { S.fees = f; });
}
init();
