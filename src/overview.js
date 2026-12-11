// Кнопка «Общий анализ»: спрашивает горизонт (краткосрок, среднесрок, долгосрок), просматривает все доступные активы
// (акции и фонды Мосбиржи, металлы, валюты, крипту OKX) и показывает только те, где сигналы совпали и прибыль к риску после комиссий достаточна.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { HZ, runScan } from './engine/scan.js';
import { gateResults } from './engine/gate.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
const MARKET = { crypto: 'Крипта', stock: 'Акция', fund: 'Фонд', metal: 'Металл', fx: 'Валюта' };
const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
let cancelled = false, state = null;

async function universe(note) {
  const fees = await fetch('config/fees.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  const b0 = fees && fees.brokers && fees.brokers[0];
  const stockFee = b0 ? b0.brokerRate + b0.exchangeStock : 0.001;
  const cryptoFee = (fees && fees.crypto && fees.crypto.okx && fees.crypto.okx.spot && fees.crypto.okx.spot.taker) || 0.001;
  const list = [], seen = new Set();
  const push = (x, market, fee, load) => { const k = market + ':' + x.id; if (seen.has(k)) return; seen.add(k); list.push({ id: x.id, name: x.name || x.id, market, price: x.price, vol: x.vol, fee, load }); };
  const mx = (tf, id) => (NO_MOEX.has(tf) ? Promise.reject(new Error('tf')) : withTimeout(moex.candles(id, tf), 20000));
  const prev = moex.mode.kind;
  try {
    moex.setMode('stocks');
    const st = await moex.stocks([1, 2]);
    st.filter((x) => !(x.vol > 0) || x.vol >= 5e6).forEach((x) => push(x, 'stock', stockFee, (tf) => mx(tf, x.id)));
  } catch (e) { note('Акции: ' + e.message); } finally { moex.setMode(prev); }
  try { (await moex.funds()).filter((f) => !moex.isMoneyMarket(f) && !f.low && (!(f.vol > 0) || f.vol >= 2e6)).forEach((x) => push(x, 'fund', stockFee, (tf) => mx(tf, x.id))); } catch (e) { note('Фонды: ' + e.message); }
  try { (await moex.metals()).forEach((x) => push(x, moex.METALS.some((m) => m.id === x.id) ? 'metal' : 'metal', stockFee, (tf) => mx(tf, x.id))); } catch (e) { note('Металлы: ' + e.message); }
  ['USD', 'EUR', 'CNY'].forEach((c) => push({ id: c + 'RUB', name: c + '/RUB' }, 'fx', 0.0005, (tf) => (NO_MOEX.has(tf) ? Promise.reject(new Error('tf')) : withTimeout(moex.fx(c, tf).then((r) => r.candles), 25000))));
  try { (await okx.topUsdt(100)).filter((x) => x.vol >= 2e6).forEach((x) => push(x, 'crypto', cryptoFee, (tf) => (NO_OKX.has(tf) ? Promise.reject(new Error('tf')) : withTimeout(okx.candles(x.id, tf, 300), 20000)))); } catch (e) { note('Крипта: ' + e.message); }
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

function close() { cancelled = true; const o = $('ogOv'); if (o) o.remove(); }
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

function chooseHorizon() {
  cancelled = false;
  shell(`<div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Общий анализ</h2><button class="mini" id="ogX">Закрыть</button></div>
  <p class="hint">Как вы хотите торговать? От ответа зависят таймфреймы, стоп и цель. Просмотр займёт столько времени, сколько нужно: проверяются акции и фонды Мосбиржи, металлы, валюты и крипта.</p>
  ${Object.entries(HZ).map(([k, h]) => `<button class="btn" data-hz="${k}" style="display:block;width:100%;text-align:left;margin:8px 0"><b>${esc(h.label)}</b><br><small>${esc(h.note)}. Стоп ${h.stopK}×ATR, цель ${h.tpK}×ATR.</small></button>`).join('')}
  <label style="display:block;margin:8px 0"><input type="checkbox" id="ogShort" checked> Включать сигналы на понижение (Short). Для акций и фондов это маржинальная торговля.</label>
  <p class="hint">Не гарантия прибыли и не инвестиционная рекомендация: это отбор по правилам на данных, которые видит приложение.</p>`);
  $('ogX').onclick = close;
  document.querySelectorAll('#ogOv [data-hz]').forEach((b) => { b.onclick = () => start(b.dataset.hz, $('ogShort').checked); });
}

async function start(hz, allowShort) {
  cancelled = false;
  const notes = [];
  shell(`<h2 style="margin:0 0 8px">${esc(HZ[hz].label)}: идёт анализ</h2><div id="ogProg" class="hint">Собираю список активов…</div><div style="height:8px;background:var(--field,#ddd);border-radius:6px;margin:8px 0"><div id="ogBar" style="height:8px;width:0;background:var(--info,#4A6B88);border-radius:6px"></div></div><button class="btn sm ghost" id="ogStop">Остановить</button>`);
  $('ogStop').onclick = () => { cancelled = true; $('ogProg').textContent = 'Останавливаю…'; };
  const t0 = Date.now();
  okx.state.sheet = false; okx.state.binance = false; if (moex.usedSnapshot) moex.usedSnapshot.sheet = false;
  let assets = [];
  try { assets = await universe((m) => notes.push(m)); } catch (e) { notes.push(e.message); }
  if (!assets.length) { shell(`<h2>Нет данных</h2><p>Не удалось собрать список активов.</p><p class="hint">${notes.map(esc).join('<br>')}</p><button class="btn sm" id="ogBack">Назад</button>`); $('ogBack').onclick = chooseHorizon; return; }
  const res = await runScan(assets, hz, {
    load: (a, tf) => a.load(tf), allowShort, concurrency: 6, isCancelled: () => cancelled,
    onProgress: (s) => {
      const p = $('ogProg'), bar = $('ogBar'); if (!p) return;
      const el = (Date.now() - t0) / 1000, eta = s.done ? Math.round((el / s.done) * (s.total - s.done)) : 0;
      p.textContent = `Просмотрено ${s.done} из ${s.total}, подходят ${s.passed}, без данных ${s.noData}. Сейчас: ${s.current}. Осталось примерно ${eta} с.`;
      bar.style.width = Math.round((s.done / s.total) * 100) + '%';
    },
  });
  if (!$('ogOv')) return;
  const results = await withPatterns(res.results);
  const quality = await fetch('data/quality.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const gate = gateResults(results, quality, { cryptoCopy: okx.state.sheet, moexCopy: !!(moex.usedSnapshot && moex.usedSnapshot.sheet) });
  state = { hz, results: gate.results, stats: res.stats, notes, gate: gate.notes, filter: 'all', short: allowShort };
  showResults();
}

function showResults() {
  const { hz, results, stats, notes, gate } = state;
  const rows = results.filter((r) => state.filter === 'all' || r.market === state.filter);
  const dots = (l) => ['macd', 'ema', 'rsi'].map((k) => `<i class="dot ${esc(l[k])}"></i>`).join('');
  const markets = ['all', ...new Set(results.map((r) => r.market))];
  shell(`<div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">${esc(HZ[hz].label)}: найдено ${rows.length}</h2><div><button class="mini" id="ogAgain">Другой горизонт</button> <button class="mini" id="ogX">Закрыть</button></div></div>
  <p class="hint">Просмотрено ${stats.done} из ${stats.total}${stats.cancelled ? ' (остановлено)' : ''}, без данных ${stats.noData}. Показаны только активы, где MACD, EMA и RSI согласны на всех таймфреймах горизонта, старший тренд не против, нет противоположной свечной фигуры на последней свече, а прибыль к риску после комиссий не ниже ${HZ[hz].minRR}.${notes.length ? ' Не загрузилось: ' + notes.map(esc).join('; ') + '.' : ''}</p>
  ${gate && gate.length ? `<p class="hint"><b>Свежесть данных.</b> ${gate.map(esc).join(' ')}</p>` : ''}
  <div class="seg" id="ogF">${markets.map((m) => `<button data-m="${m}" class="${m === state.filter ? 'on' : ''}">${m === 'all' ? 'Все' : MARKET[m]}</button>`).join('')}</div>
  ${rows.length ? `<div class="scroll"><table id="ogT"><tr><th>Актив</th><th>Рынок</th><th>Напр.</th><th>Цена</th><th>Согласие</th><th>Светофор</th><th>ATR, %</th><th>Стоп</th><th>Цель</th><th>R:R чистый</th></tr>${rows.map((r, i) => `<tr data-i="${results.indexOf(r)}" style="cursor:pointer"><td><b>${esc(r.name)}</b></td><td>${MARKET[r.market]}</td><td>${r.dir === 'long' ? 'Long' : 'Short' + (r.needMargin ? ' (маржа)' : '')}</td><td>${px(r.price)}</td><td>${nf(r.consensus * 100, 0)} %</td><td>${dots(r.lights)}</td><td>${nf(r.atrPct, 2)}</td><td>${px(r.stop)}</td><td>${px(r.tp)}</td><td>${nf(r.rr, 2)}</td></tr>`).join('')}</table></div>` : '<p>Сейчас нет активов, которые проходят все проверки на этом горизонте. Это нормальный результат: рынок не всегда даёт чёткие входы.</p>'}
  <div id="ogD"></div><p class="hint">Нажмите на строку, чтобы увидеть детали. Результат не гарантирует прибыль и не является инвестиционной рекомендацией.</p>`);
  $('ogX').onclick = close; $('ogAgain').onclick = chooseHorizon;
  $('ogF').onclick = (e) => { const m = e.target.dataset.m; if (m) { state.filter = m; showResults(); } };
  const t = $('ogT');
  if (t) t.onclick = (e) => { const tr = e.target.closest('tr[data-i]'); if (tr) detail(state.results[+tr.dataset.i]); };
}

function detail(r) {
  const tfr = Object.entries(r.detail).map(([tf, l]) => `<tr><td>${esc(tf)}</td><td><i class="dot ${esc(l.macd)}"></i></td><td><i class="dot ${esc(l.ema)}"></i></td><td><i class="dot ${esc(l.rsi)}"></i></td><td>${nf(l.rsiValue, 0)}</td></tr>`).join('');
  const pats = (r.patterns || []).length ? r.patterns.map((p) => `${esc(p.name)} (${p.ago === 0 ? 'последняя свеча' : p.ago + ' св. назад'}, ${p.bias === 'bull' ? 'бычья' : p.bias === 'bear' ? 'медвежья' : 'нейтральная'})`).join('; ') : 'выраженных фигур нет';
  $('ogD').innerHTML = `<h3>${esc(r.name)}: ${r.dir === 'long' ? 'Long' : 'Short'}</h3>
  <p>Вход около ${px(r.price)}, стоп ${px(r.stop)}, цель ${px(r.tp)}. Прибыль к риску после комиссий ${nf(r.rr, 2)} (комиссия ${nf(r.fee * 100, 3)} % за сторону). Типичный размах цены (ATR) ${nf(r.atrPct, 2)} % за свечу таймфрейма ${esc(r.mainTf)}.</p>
  <div class="scroll"><table><tr><th>Таймфрейм</th><th>MACD</th><th>EMA</th><th>RSI</th><th>RSI, знач.</th></tr>${tfr}</table></div>
  <p>Свечные фигуры (${esc(r.mainTf)}): ${pats}.</p>
  <p class="hint">Полная карточка (отрасль, чем занимается, от чего зависит цена, фундаментальный анализ, новости, расчёт на вашу сумму и запись в журнал) появится на следующих этапах.</p>`;
}

if (typeof document !== 'undefined') {
  const mount = () => {
    if ($('ogBtn') || !document.body) return;
    const b = document.createElement('button');
    b.id = 'ogBtn'; b.type = 'button'; b.className = 'btn'; b.textContent = 'Общий анализ';
    b.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:9000;box-shadow:0 4px 16px rgba(0,0,0,.3)';
    b.onclick = chooseHorizon;
    document.body.appendChild(b);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
}
