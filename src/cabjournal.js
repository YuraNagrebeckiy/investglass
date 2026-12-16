// Журнал сделок внутри «Кабинета»: все сделки (ручные из журнала и автоматические из автоторговли), открытые и закрытые, с датой и временем входа и выхода,
// причиной входа и выхода, графиком, сравнением с текущей ценой и разбором ошибок. Блок добавляется под карточкой кабинета и переживает её перерисовку.
import * as journal from './journal.js';
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { createStore, idbBackend } from './store/simstore.js';
import { fromJournal, fromAuto, analyze, money, fmtTs, holdText, fmt } from './engine/tradereview.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cssv = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const { nf, sg } = fmt;
const px = (x) => (Number.isFinite(+x) && x !== null ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4)) : '—');
const st = { f: 'all', src: 'all', q: '', limit: 30 };
let items = [], loaded = 0, busy = false;
const stores = {};
const store = (cls) => (stores[cls] ||= createStore(idbBackend('investglass-sim-' + cls)));

const css = document.createElement('style');
css.textContent = `#cabJ .cj-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0}#cabJ .cj-bar button.on{background:var(--ink,#2b2b2b);color:#fff}#cabJ input.cj-q{max-width:170px}
.cj-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px;margin:8px 0}.cj-card{border:1px solid var(--field-b,#ddd);border-radius:14px;padding:10px;cursor:pointer;background:var(--kpi,#f4f1ea)}.cj-card:active{opacity:.8}
.cj-h{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between}.cj-t{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0}.cj-t small,.cj-w small{display:block;opacity:.7;font-size:11px}.cj-t b{display:block;font-size:13px}.cj-t span{font-size:12px}
.cj-w{font-size:12px;margin-top:4px;line-height:1.35}.cj-w div{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.cj-c{height:320px;margin:10px 0;border-radius:16px;overflow:hidden;background:var(--kpi,#f4f1ea)}
.cj-f{padding:8px 10px;border-radius:10px;margin:6px 0;font-size:13px;line-height:1.4;background:var(--kpi,#f4f1ea)}.cj-f.bad{border-left:4px solid var(--bad,#A94841)}.cj-f.warn{border-left:4px solid var(--warn,#8E6420)}.cj-f.ok{border-left:4px solid var(--ok,#3F7052)}.cj-f.info{border-left:4px solid var(--info,#4A6B88)}.cj-full{font-size:13px;line-height:1.45}.cj-link{font-weight:700;text-decoration:underline;cursor:pointer;color:inherit;white-space:nowrap}tr.cj-on td{background:var(--kpi,#f4f1ea)}.cj-tab{font-size:13px}.cj-tab td,.cj-tab th{padding:6px 8px;vertical-align:top}
.cj-box{margin:10px 0;border:1px solid var(--field-b,#ddd);border-radius:16px;background:var(--bg,#fff);overflow:hidden}.cj-in{padding:10px}.cj-d .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}.cj-d h3{margin:12px 0 6px}
@media(min-width:900px){.cj-wide .cj-d{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:18px;align-items:start}}
@media(max-width:760px){.cj-m{display:none}.cj-c{height:260px}.cj-in{padding:8px}}`;
document.head.appendChild(css);

async function gather() {
  const out = [];
  for (const r of journal.all()) { try { out.push(fromJournal(r, r.status === 'closed' ? journal.resultOf(r) : null)); } catch { /* повреждённая запись */ } }
  for (const cls of ['crypto', 'moex']) {
    try {
      const s = store(cls), [ps, ds] = await Promise.all([s.listPositions(), s.listDecisions(1000)]);
      const opens = new Map(ds.filter((d) => d.kind === 'open').map((d) => [d.key, d]));
      for (const p of ps) out.push(fromAuto(p, opens.get(p.id), cls));
    } catch { /* хранилище автоторговли недоступно */ }
  }
  return out.sort((a, b) => (b.entryTs || 0) - (a.entryTs || 0));
}
async function refresh(force) {
  if (busy || (!force && Date.now() - loaded < 4000)) return;
  busy = true;
  try { items = await gather(); loaded = Date.now(); } finally { busy = false; }
  draw();
}

const shown = () => items.filter((r) => (st.f === 'all' || r.status === st.f) && (st.src === 'all' || (st.src === 'auto') === (r.src === 'auto')) && (!st.q || (r.symbol + ' ' + r.name).toLowerCase().includes(st.q.toLowerCase())));
function totals(list) {
  const by = {};
  for (const r of list) if (r.status === 'closed' && r.net != null) { const t = (by[r.cur] ||= { net: 0, w: 0, n: 0 }); t.net += r.net; t.n++; if (r.net > 0) t.w++; }
  return Object.entries(by).map(([c, t]) => `${sg(t.net)} ${c} (${t.w} из ${t.n} в плюс)`).join('; ');
}
function card(r) {
  const open = r.status === 'open', cls = open ? '' : r.net > 0 ? 'good' : r.net < 0 ? 'bad' : '';
  const res = open ? 'Открыта' : r.net != null ? money(r.net, r.cur) : (r.pnlPct != null ? sg(r.pnlPct) + ' %' : 'Закрыта');
  return `<div class="cj-card" data-id="${esc(r.id)}"><div class="cj-h"><span><b>${esc(r.symbol)}</b> ${r.src === 'auto' ? '<span class="tag">авто</span>' : ''} <small>${r.dir === 'short' ? 'Short' : 'Long'}</small></span><b class="${cls}">${esc(res)}</b></div>
  <div class="cj-t"><div><small>Вход</small><b>${esc(fmtTs(r.entryTs))}</b><span>${px(r.entry)}</span></div><div><small>Выход</small><b>${open ? 'позиция открыта' : esc(fmtTs(r.exitTs))}</b><span>${open ? 'стоп ' + px(r.stop) + ', тейк ' + px(r.tp) : px(r.exit)}</span></div></div>
  <div class="cj-w"><small>Причина входа</small><div>${esc(r.entryWhy)}</div></div>${open ? '' : `<div class="cj-w"><small>Причина выхода</small><div>${esc(r.exitWhy)}</div></div>`}</div>`;
}
function draw() {
  const box = $('cabJ');
  if (!box) return;
  const all = shown(), nOpen = items.filter((r) => r.status === 'open').length, nClosed = items.length - nOpen, tot = totals(items);
  const b = (grp, k, t) => `<button class="mini ${st[grp] === k ? 'on' : ''}" data-g="${grp}" data-k="${k}">${t}</button>`;
  box.innerHTML = `<h3>Журнал сделок</h3><p class="hint">Все сделки в одном месте: ручные из журнала и автоматические. Нажмите на сделку, чтобы увидеть график, причины входа и выхода, сравнение с текущей ценой и разбор ошибок. Всего ${items.length}: открытых ${nOpen}, закрытых ${nClosed}.${tot ? ' Итог по закрытым: ' + esc(tot) + '.' : ''}</p>
  <div class="cj-bar">${b('f', 'all', 'Все')}${b('f', 'open', 'Открытые')}${b('f', 'closed', 'Закрытые')}<span style="opacity:.4">|</span>${b('src', 'all', 'Любые')}${b('src', 'auto', 'Автоторговля')}${b('src', 'manual', 'Мои')}<input class="cj-q" id="cjQ" placeholder="Актив" value="${esc(st.q)}"></div>
  ${all.length ? `<div class="cj-grid">${all.slice(0, st.limit).map(card).join('')}</div>${all.length > st.limit ? `<button class="btn sm ghost" id="cjMore">Показать ещё (${all.length - st.limit})</button>` : ''}` : `<p class="hint">${loaded ? 'Сделок по этому фильтру нет.' : 'Загружаю…'}</p>`}`;
  box.onclick = (e) => {
    const g = e.target.closest('[data-g]'); if (g) { st[g.dataset.g] = g.dataset.k; st.limit = 30; draw(); return; }
    if (e.target.id === 'cjMore') { st.limit += 30; draw(); return; }
    const c = e.target.closest('.cj-card'); if (c) openDeal(c.dataset.id);
  };
  decorate();
  const q = $('cjQ'); if (q) q.oninput = () => { st.q = q.value; st.limit = 30; const pos = q.selectionStart; draw(); const n = $('cjQ'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
}

async function ensureLib() {
  if (window.LightweightCharts) return;
  for (const src of ['https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js', 'https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js']) {
    try { await new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); if (window.LightweightCharts) return; } catch { /* пробуем следующий адрес */ }
  }
  throw new Error('библиотека графиков не загрузилась');
}
async function candlesFor(r) {
  const age = (Date.now() - (r.entryTs || Date.now())) / 864e5, tf = age <= 10 ? '1h' : '1d';
  const cs = r.market === 'crypto' ? await okx.candles(r.symbol, tf) : r.market === 'fx' ? (await moex.fx(String(r.symbol).replace('RUB', ''), tf)).candles : await moex.candles(r.symbol, tf);
  return { cs, tf };
}
function paint(chart, series, r, cs) {
  const line = (price, color, title, style = 0) => { if (Number.isFinite(price)) series.createPriceLine({ price, color, lineWidth: 2, lineStyle: style, axisLabelVisible: true, title }); };
  line(r.entry, cssv('--info') || '#4A6B88', 'Вход'); line(r.stop0 ?? r.stop, cssv('--bad') || '#A94841', 'Стоп', 2); line(r.tp0 ?? r.tp, cssv('--ok') || '#3F7052', 'Тейк', 2);
  if (r.status === 'closed') line(r.exit, cssv('--warn') || '#8E6420', 'Выход', 1);
  const dur = cs.length > 1 ? cs[1].t - cs[0].t : 3600, marks = [], at = (ms) => (Number.isFinite(ms) ? cs.find((c) => c.t + dur > ms / 1000 && c.t <= ms / 1000) : null);
  const eb = at(r.entryTs), xb = r.status === 'closed' ? at(r.exitTs) : null, short = ((ms) => new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
  if (eb) marks.push({ time: eb.t, position: r.dir === 'short' ? 'aboveBar' : 'belowBar', color: cssv('--info') || '#4A6B88', shape: r.dir === 'short' ? 'arrowDown' : 'arrowUp', text: 'Вход ' + short(r.entryTs) });
  if (xb) marks.push({ time: xb.t, position: r.dir === 'short' ? 'belowBar' : 'aboveBar', color: cssv('--warn') || '#8E6420', shape: r.dir === 'short' ? 'arrowUp' : 'arrowDown', text: 'Выход ' + short(r.exitTs) });
  marks.sort((a, b) => a.time - b.time);
  try { series.setMarkers(marks); } catch { /* метки не поддержаны */ }
  return { eb: !!eb, xb: !!xb };
}

function findings(a) { return a.findings.map((f) => `<div class="cj-f ${f.kind}">${{ bad: '⛔', warn: '⚠️', ok: '✅', info: 'ℹ️' }[f.kind]} ${esc(f.text)}</div>`).join('') || '<p class="hint">Замечаний нет.</p>'; }
function nowBlock(r, a, res) {
  const c = a.current;
  if (!c) return '<p class="hint">Текущая цена не загрузилась: сравнение недоступно.</p>';
  const col = (x) => (x > 0 ? 'good' : x < 0 ? 'bad' : '');
  const k = (t, v, cls = '') => `<div class="k"><small>${t}</small><b class="${cls}">${v}</b></div>`;
  const rows = [k('Цена сейчас', px(c.price)), k('От входа ' + (r.dir === 'short' ? '(Short)' : '(Long)'), sg(c.sincePct) + ' %', col(c.sincePct))];
  if (r.status === 'closed') { rows.push(k('После выхода', c.afterExitPct != null ? sg(c.afterExitPct) + ' %' : '—', col(c.afterExitPct))); if (c.holdGross != null) rows.push(k('Если бы держали до сих пор', money(c.holdGross, r.cur) + ' без комиссий', col(c.holdGross))); }
  else { if (res) rows.push(k('Результат сейчас, с комиссиями', money(res.net, r.cur) + (res.pctInvested != null ? ' (' + sg(res.pctInvested) + ' % от вложенного)' : ''), col(res.net))); if (c.floatR != null) rows.push(k('Сейчас в R', sg(c.floatR) + ' R', col(c.floatR))); if (c.floatGross != null) rows.push(k('До комиссий', money(c.floatGross, r.cur), col(c.floatGross))); if (c.toStopPct != null) rows.push(k('До стопа', nf(c.toStopPct) + ' %', c.toStopPct < 0 ? 'bad' : '')); if (c.toTpPct != null) rows.push(k('До тейка', nf(c.toTpPct) + ' %', c.toTpPct < 0 ? 'good' : '')); }
  return `<div class="kpis">${rows.join('')}</div>`;
}
const views = new Map(), cache = new Map(), expanded = new Set();
function dropView(root) { const v = root && views.get(root); if (v) { try { v.ro && v.ro.disconnect(); v.chart && v.chart.remove(); } catch { /* уже удалён */ } views.delete(root); } }
async function candlesCached(r) {
  const c = cache.get(r.id);
  if (c && Date.now() - c.at < 60000) return c;
  const x = await candlesFor(r), v = { ...x, at: Date.now() };
  cache.set(r.id, v);
  return v;
}
// Содержимое сделки: график, причины, сравнение с текущей ценой, разбор. root: окно или строка таблицы кабинета; onClose: закрыть или свернуть.
async function mountDeal(r, root, onClose, closeLabel) {
  dropView(root);
  const token = r.id + ':' + Date.now();
  root.__tok = token;
  const q = (s) => root.querySelector(s), alive = () => root.isConnected && root.__tok === token;
  const open = r.status === 'open', kk = (t, v, sub = '') => `<div class="k"><small>${t}</small><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const led = (r.raw && r.raw.ledger) || {}, feeTxt = open ? (led.fee != null ? nf(led.fee) + ' ' + r.cur : '—') : (r.fees != null ? nf(r.fees) + ' ' + r.cur : '—');
  root.innerHTML = `<div class="sh-head"><div><h2>${esc(r.symbol)} <small>${r.dir === 'short' ? 'Short' : 'Long'}${r.src === 'auto' ? ' · автоторговля' : ''}</small></h2><span class="hint">${open ? 'Открытая сделка' : 'Закрытая сделка'}</span></div><button class="mini cjX">${closeLabel}</button></div>
  <div class="cj-d"><div class="cj-lf">
  <div class="kpis">${kk('Вход', esc(fmtTs(r.entryTs)), 'цена ' + px(r.entry))}${kk('Выход', open ? 'ещё в сделке' : esc(fmtTs(r.exitTs)), open ? '' : 'цена ' + px(r.exit))}${kk('Результат', open ? '—' : esc(money(r.net, r.cur)), r.pnlR != null ? sg(r.pnlR) + ' R' : '')}${kk('Время в сделке', esc(holdText(r.entryTs, open ? Date.now() : r.exitTs)))}</div>
  <div class="kpis">${kk('Стоп (начальный)', px(r.stop0 ?? r.stop))}${kk('Тейк (начальный)', px(r.tp0 ?? r.tp))}${kk('Объём', px(r.qty))}${led.margin != null ? kk('Маржа', nf(led.margin) + ' ' + r.cur) : ''}${kk(open ? 'Комиссия входа' : 'Комиссии', feeTxt)}</div>
  <div class="cj-c cjChart"></div><p class="hint cjTf">Загружаю график…</p></div>
  <div class="cj-rt"><h3>Причина входа</h3><p class="cj-full">${esc(r.entryWhy)}</p>${open ? '' : `<h3>Причина выхода</h3><p class="cj-full">${esc(r.exitWhy)}</p>`}
  <h3>Сравнение с текущим состоянием актива</h3><div class="cjNow"><p class="hint">Загружаю цену…</p></div>
  <h3>Разбор ошибок</h3><div class="cjRev"><p class="hint">Считаю…</p></div></div></div>
  ${r.src === 'journal' ? '<div class="row"><button class="btn sm ghost cjEdit">Заметка и правка в журнале</button></div>' : ''}
  <div class="note">Разбор строится по свечам и записи сделки, это учебная оценка задним числом, а не рекомендация. Сделки виртуальные.</div>`;
  q('.cjX').onclick = onClose;
  const ed = q('.cjEdit'); if (ed) ed.onclick = () => import('./jwin.js').then((m) => m.openEntry(r.raw.id)).catch(() => {});
  try {
    const { cs, tf } = await candlesCached(r);
    if (!alive()) return;
    const a = analyze(r, cs, Date.now());
    let res = null; try { res = open && r.src === 'journal' && a.current ? journal.resultOf(r.raw, a.current.price, Date.now()) : null; } catch { /* нет данных для расчёта */ }
    q('.cjNow').innerHTML = nowBlock(r, a, res); q('.cjRev').innerHTML = findings(a);
    await ensureLib();
    if (!alive()) return;
    const el = q('.cjChart'), LW = window.LightweightCharts;
    el.innerHTML = '';
    const chart = LW.createChart(el, { height: el.clientHeight || 300, layout: { background: { color: 'transparent' }, textColor: cssv('--txt') }, grid: { vertLines: { color: cssv('--grid') }, horzLines: { color: cssv('--grid') } }, timeScale: { timeVisible: true }, rightPriceScale: { borderColor: cssv('--grid') } });
    const series = chart.addCandlestickSeries({ upColor: '#3F7052', downColor: '#A94841', borderVisible: false, wickUpColor: '#3F7052', wickDownColor: '#A94841' });
    series.setData(cs.map((c) => ({ time: c.t, open: c.o, high: c.h, low: c.l, close: c.c })));
    const m = paint(chart, series, r, cs);
    chart.timeScale().fitContent();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (el.clientWidth) chart.applyOptions({ width: el.clientWidth }); }) : null;
    if (ro) ro.observe(el);
    views.set(root, { chart, ro });
    q('.cjTf').textContent = `Свечи ${tf}. Линии: вход, начальные стоп и тейк${open ? '' : ', выход'}. ${m.eb ? '' : 'Момент входа раньше загруженных свечей, метка не показана. '}${open || m.xb ? '' : 'Момент выхода вне загруженных свечей. '}`;
  } catch (e) {
    if (!alive()) return;
    q('.cjTf').textContent = 'Не удалось загрузить график или цену: ' + e.message;
    q('.cjNow').innerHTML = '<p class="hint">Текущая цена не загрузилась.</p>';
    q('.cjRev').innerHTML = findings(analyze(r, [], Date.now()));
  }
}
function openDeal(id) {
  const r = items.find((x) => x.id === id);
  if (!r) return;
  let sh = $('cjSheet');
  if (!sh) { sh = document.createElement('div'); sh.id = 'cjSheet'; sh.className = 'sheet'; document.body.appendChild(sh); }
  dropView(sh.firstElementChild);
  sh.hidden = false; sh.innerHTML = '<div class="panel"></div>';
  const root = sh.firstElementChild, close = () => { dropView(root); sh.hidden = true; };
  sh.onclick = (e) => { if (e.target === sh) close(); };
  mountDeal(r, root, close, 'Закрыть');
}

// В таблице «Открытые сделки» кабинета: колонка с датой и временем входа, название раскрывает всю информацию под строкой.
const numOf = (s) => parseFloat(String(s).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
const boxFor = (wrap, id) => [...wrap.parentNode.children].find((x) => x.classList && x.classList.contains('cj-box') && x.dataset.for === id);
const setArrow = (tr, on) => { const a = tr.querySelector('.cj-link'); if (a) a.textContent = a.dataset.sym + (on ? ' ▴' : ' ▾'); };
function toggleRow(tr, force) {
  const id = tr.dataset.deal, wrap = tr.closest('.scroll') || tr.closest('table'), cur = boxFor(wrap, id);
  if (cur && force !== true) { dropView(cur.querySelector('.cj-in')); cur.remove(); tr.classList.remove('cj-on'); setArrow(tr, false); expanded.delete(id); return; }
  if (cur) return;
  const r = items.find((x) => x.id === id);
  if (!r) return;
  const box = document.createElement('div');
  box.className = 'cj-box cj-wide'; box.dataset.for = id; box.innerHTML = '<div class="cj-in"></div>';
  let at = wrap;
  while (at.nextElementSibling && at.nextElementSibling.classList.contains('cj-box')) at = at.nextElementSibling;
  at.insertAdjacentElement('afterend', box);
  tr.classList.add('cj-on'); setArrow(tr, true); expanded.add(id);
  mountDeal(r, box.firstElementChild, () => toggleRow(tr, false), 'Свернуть');
  if (force !== true) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
const HIDE_ON_PHONE = new Set(['Маржа', 'Стоит, ₽', 'Результат, ₽']);
function decorate() {
  const sec = $('cabinet');
  if (!sec || !items.length) return;
  sec.querySelectorAll('h3').forEach((h) => {
    if (!/^Открытые сделки/.test(h.textContent.trim())) return;
    const t = h.nextElementSibling && h.nextElementSibling.querySelector('table');
    if (!t || t.dataset.cj) return;
    t.dataset.cj = '1'; t.classList.add('cj-tab');
    const rows = [...t.rows];
    rows[0].cells[1].insertAdjacentHTML('afterend', '<th>Дата входа</th>');
    rows.slice(1).forEach((tr) => {
      const c = tr.cells, sym = c[0].textContent.trim(), dir = /short/i.test(c[1].textContent) ? 'short' : 'long', ent = numOf(c[2].textContent);
      const cand = items.filter((r) => r.src === 'journal' && r.status === 'open' && r.symbol === sym && r.dir === dir).sort((p, q) => Math.abs(p.entry - ent) - Math.abs(q.entry - ent))[0];
      c[1].insertAdjacentHTML('afterend', `<td style="white-space:nowrap">${cand ? esc(fmtTs(cand.entryTs)).replace(', ', '<br>') : '—'}</td>`);
      if (!cand) return;
      c[0].innerHTML = `<a href="#" class="cj-link" data-sym="${esc(sym)}">${esc(sym)} ▾</a>`;
      tr.dataset.deal = cand.id;
    });
    const heads = [...rows[0].cells].map((x) => x.textContent.trim());
    rows.forEach((tr) => [...tr.cells].forEach((cell, i) => { if (HIDE_ON_PHONE.has(heads[i])) cell.classList.add('cj-m'); }));
    rows.slice(1).forEach((tr) => { if (tr.dataset.deal && expanded.has(tr.dataset.deal)) toggleRow(tr, true); });
  });
}

function inject() {
  const sec = $('cabinet');
  if (!sec || $('cabJ')) return;
  const box = document.createElement('div');
  box.id = 'cabJ'; box.className = 'card glass';
  sec.appendChild(box);
  for (const [root] of views) if (!root.isConnected) dropView(root);
  draw();
  refresh(false);
}
function attach() {
  const sec = $('cabinet');
  if (!sec) return false;
  if (!sec.__cj) {
    sec.__cj = true; new MutationObserver(inject).observe(sec, { childList: true });
    sec.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('.cj-link'); if (!a) return; e.preventDefault(); const tr = a.closest('tr'); if (tr && tr.dataset.deal) toggleRow(tr); });
  }
  inject();
  return true;
}
if (typeof document !== 'undefined') {
  if (!attach()) { const mo = new MutationObserver(() => { if (attach()) mo.disconnect(); }); mo.observe(document.body, { childList: true, subtree: true }); }
  window.addEventListener('ig-ledger', () => refresh(false));
  window.addEventListener('ig-journal', () => refresh(true));
  setInterval(() => { const s = $('cabinet'); if (s && s.classList.contains('on') && !document.hidden) refresh(false); }, 15000);
}
