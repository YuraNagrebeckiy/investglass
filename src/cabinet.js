// Вкладка «Кабинет»: кошелёк, брокеры, завод и вывод денег с налогом, покупка и продажа валюты, модули бумаг (акции и другие через cabplug.js), сводка и журнал операций. Состояние хранится в этом браузере (профиль учитывается).
import { newState, addBroker, topUp, deposit, withdraw, taxOwed, maxWithdraw, withdrawTax, settleYear } from './engine/ledger.js';
import { CURRENCIES, quote, buyFx, sellFx, totals, fxHoldings, selfTaxOwed, paySelfTax } from './engine/fxops.js';
import { plugins } from './cabplug.js';
import * as moex from './data/moex.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rub = (x) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x || 0) + ' ₽';
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + rub(Math.abs(x));
const num4 = (x) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 }).format(x || 0);
const r2 = (x) => Math.round(x * 100) / 100;
const KEY = 'ig_cabinet';
let state = null, fees = null, fxFees = null, msg = '', quotes = {}, qInfo = { source: '', t: 0, err: '' };

const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1) return s; } catch { /* нет данных */ } return newState(); };
const save = () => localStorage.setItem(KEY, JSON.stringify(state));
const val = (sel) => parseFloat(String((document.querySelector(sel) || {}).value || '').replace(/\s/g, '').replace(',', '.'));
const apply = (r, ok) => { if (r.error) { msg = '⚠ ' + r.error; } else { state = r.state; save(); msg = ok || ''; } render(); };
const num = (id) => val('#' + id);
const amt = (key) => val(`[data-amt="${key}"]`);
const ctx = () => ({ getState: () => state, apply, rerender: render, fees, fmt: { rub, sg, num4, esc } });

// Комиссия брокера за валюту: из config/fxfees.json, иначе ставка по акциям этого тарифа (с предупреждением).
function fxFee(b) {
  const own = fxFees && fxFees.brokers && fxFees.brokers[b.brokerId];
  if (own) return { rate: own.rate, verify: !!own.verify, note: own.source };
  const t = ((fees && fees.brokers) || []).find((x) => x.id === b.brokerId);
  return { rate: t ? t.brokerRate + (t.exchangeStock || 0) : 0.001, verify: true, note: 'ставка за валюту для этого тарифа не загружена: взята ставка по акциям, уточните у брокера' };
}

async function loadQuotes() {
  const spread = (fxFees && fxFees.spread) || 0.0002;
  await Promise.all(CURRENCIES.map(async (c) => {
    try {
      const r = await moex.fx(c, '1d'), last = r.candles[r.candles.length - 1];
      if (last && last.c > 0) { quotes[c] = quote(last.c, spread); qInfo.source = r.source; }
    } catch (e) { qInfo.err = e.message; }
  }));
  qInfo.t = Date.now();
  render();
}

function render() {
  const sec = $('cabinet'); if (!sec) return;
  for (const b of state.brokers) { const r = settleYear(state, b.key); if (r.state && !r.error) state = r.state; }
  const m = totals(state, quotes), list = (fees && fees.brokers) || [], held = fxHoldings(state, quotes), c = ctx();
  const papers = r2(plugins.reduce((a, p) => a + (p.valueOf ? p.valueOf(state) : 0), 0));
  m.capital = r2(m.capital + papers); m.net = r2(m.net + papers);
  const labels = { start: 'Старт', topup: 'Пополнение', deposit: 'Завод', withdraw: 'Вывод', tax: 'Налог', trade: 'Сделка', fxbuy: 'Покупка валюты', fxsell: 'Продажа валюты', selftax: 'Налог по валюте' };
  plugins.forEach((p) => Object.assign(labels, p.opLabels || {}));
  const free = list.filter((b) => b.id !== 'custom' && !state.brokers.some((x) => x.brokerId === b.id));
  const kpi = (t, v, cls = '') => `<div class="k"><small>${t}</small><b class="${cls}">${v}</b></div>`;
  const years = Object.keys(state.selfTax || {}).filter((y) => selfTaxOwed(state, y) > 0);
  const qLine = Object.keys(quotes).length ? CURRENCIES.filter((x) => quotes[x]).map((x) => `${x}: покупка ${num4(quotes[x].ask)} ₽, продажа ${num4(quotes[x].bid)} ₽`).join('; ') + (qInfo.source ? '. Источник курса: ' + esc(qInfo.source) : '') : (qInfo.t ? 'Курсы не загрузились: ' + esc(qInfo.err || 'нет ответа') : 'Курсы загружаются…');
  sec.innerHTML = `<div class="card glass"><h2>Кабинет</h2>
  <p class="hint">Игровой счёт: всё считается как в жизни, но деньги виртуальные. Старт 100 000 ₽ в кошельке. Деньги нужно завести на счёт брокера, прежде чем покупать на них. При выводе брокер удерживает НДФЛ с прибыли по ценным бумагам; с валютных сделок налог платите сами. Облигации и крипта появятся в следующих обновлениях.</p>
  <div class="kpis">${kpi('Весь капитал', rub(m.capital))}${kpi('Вложено извне', rub(m.external))}${papers ? kpi('Бумаги по рынку', rub(papers)) : ''}${kpi('Налог удержан брокером', rub(m.taxPaid))}${kpi('Налог к удержанию брокером', rub(m.owed))}${kpi('Налог по валюте, платить самому', rub(m.selfOwed))}${kpi('Чистая прибыль', sg(m.net), m.net > 0 ? 'good' : m.net < 0 ? 'bad' : '')}</div>
  <p class="hint">Чистая прибыль = весь капитал (деньги, валюта по цене продажи и бумаги по последней цене) минус налоги, которые ещё предстоит заплатить, минус вложенное извне.</p>
  ${msg ? `<div class="note">${esc(msg)}</div>` : ''}
  ${years.map((y) => `<div class="note">Налог по валютным сделкам за ${esc(y)} год: ${rub(selfTaxOwed(state, y))}. По правилам декларацию 3-НДФЛ подают до 30 апреля, налог платят до 15 июля следующего года. <button class="btn sm" data-pay="${esc(y)}">Оплатить из кошелька</button></div>`).join('')}
  <h3>Кошелёк (деньги вне брокера)</h3>
  <div class="kpis">${kpi('Рубли', rub(m.wallet))}</div>
  <div class="row"><input id="cabTop" type="number" inputmode="decimal" step="any" min="0" placeholder="Сколько добавить, ₽" style="max-width:220px"><button class="btn sm" id="cabTopGo">Добавить деньги</button></div>
  <h3>Брокеры</h3>
  ${state.brokers.length ? '' : '<p class="hint">Брокеров пока нет. Добавьте того, у кого у вас реальный счёт: комиссии и тарифы будут считаться по нему.</p>'}
  ${free.length ? `<div class="row"><select id="cabBrk" style="max-width:320px">${free.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select><button class="btn sm" id="cabBrkGo">Добавить брокера</button></div>` : ''}
  ${state.brokers.map((b) => {
    const owed = taxOwed(b), f = fxFee(b), hs = held.filter((h) => h.key === b.key);
    return `<div class="card glass" style="margin:8px 0"><b>${esc(b.name)}</b>
    <div class="kpis">${kpi('Рубли на счёте', rub(b.cash.RUB))}${kpi('Заведено', rub(b.deposited))}${kpi('Выведено', rub(b.withdrawn))}${kpi('Результат по бумагам за ' + b.year, sg(b.realizedYtd))}${kpi('Налог к удержанию', rub(owed))}</div>
    <div class="row"><input data-amt="${esc(b.key)}" type="number" inputmode="decimal" step="any" min="0" placeholder="Сумма, ₽" style="max-width:200px"><button class="btn sm" data-dep="${esc(b.key)}">Завести</button><button class="btn sm ghost" data-wd="${esc(b.key)}">Вывести</button></div>
    <p class="hint" data-prev="${esc(b.key)}">Можно вывести не больше ${rub(maxWithdraw(b))}: остаток за вычетом налога. Выводятся только рубли: валюту и бумаги сначала нужно продать.</p>
    <h3 style="margin-top:12px">Валюта</h3>
    <p class="hint">Комиссия брокера за валюту ${(f.rate * 100).toFixed(3).replace('.', ',')} % с каждой сделки${f.verify ? ' (сверьте с вашим тарифом)' : ''}. ${esc(f.note || '')}</p>
    ${hs.length ? `<div class="scroll"><table><tr><th>Валюта</th><th>Количество</th><th>Средняя цена</th><th>Стоит сейчас</th><th>Результат</th></tr>${hs.map((h) => `<tr><td>${h.cur}</td><td>${num4(h.qty)}</td><td>${h.avg ? num4(h.avg) + ' ₽' : '—'}</td><td>${h.value != null ? rub(h.value) : '—'}</td><td>${h.pnl != null ? sg(h.pnl) : '—'}</td></tr>`).join('')}</table></div>` : '<p class="hint">Валюты на этом счёте пока нет.</p>'}
    <div class="row"><select data-cur="${esc(b.key)}" style="max-width:110px">${CURRENCIES.map((x) => `<option>${x}</option>`).join('')}</select><input data-q="${esc(b.key)}" type="number" inputmode="decimal" step="any" min="0" placeholder="Сколько валюты" style="max-width:170px"><button class="btn sm" data-buy="${esc(b.key)}">Купить</button><button class="btn sm ghost" data-sell="${esc(b.key)}">Продать</button></div>
    ${plugins.map((p) => (p.brokerHtml ? p.brokerHtml(b, c) : '')).join('')}</div>`;
  }).join('')}
  ${state.brokers.length ? `<p class="hint">${qLine}. Покупка идёт по цене продавца, продажа по цене покупателя: разница плюс комиссия — ваша цена входа в сделку.</p>` : ''}
  <h3>Операции</h3>
  ${state.ops.length ? `<div class="scroll"><table><tr><th>Дата</th><th>Операция</th><th>Брокер</th><th>Сумма</th><th>Комментарий</th></tr>${state.ops.slice(0, 100).map((o) => `<tr><td>${esc(new Date(o.ts).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }))}</td><td>${esc(labels[o.type] || o.type)}</td><td>${esc(o.broker || '')}</td><td>${sg(o.amount)}</td><td>${esc(o.note || '')}</td></tr>`).join('')}</table></div>` : ''}
  <div class="row"><button class="btn sm ghost" id="cabReset">Начать с нуля (100 000 ₽)</button></div>
  <div class="note">Это учебная симуляция, не налоговая консультация. Реальный порядок удержания налога зависит от договора с брокером.</div></div>`;
  $('cabTopGo').onclick = () => apply(topUp(state, num('cabTop')), 'Кошелёк пополнен.');
  const bg = $('cabBrkGo'); if (bg) bg.onclick = () => { const id = $('cabBrk').value, b = list.find((x) => x.id === id); apply(addBroker(state, { brokerId: id, name: b ? b.name : id }), 'Брокер добавлен.'); };
  sec.querySelectorAll('[data-dep]').forEach((x) => { x.onclick = () => apply(deposit(state, x.dataset.dep, amt(x.dataset.dep)), 'Деньги заведены на счёт брокера.'); });
  sec.querySelectorAll('[data-wd]').forEach((x) => { x.onclick = () => { const r = withdraw(state, x.dataset.wd, amt(x.dataset.wd)); apply(r, r.tax != null ? (r.tax > 0 ? 'Выведено, брокер удержал налог ' + rub(r.tax) + '.' : 'Выведено, налог не удерживался.') : ''); }; });
  sec.querySelectorAll('[data-amt]').forEach((x) => { x.oninput = () => { const b = state.brokers.find((q) => q.key === x.dataset.amt), a = parseFloat(x.value), p = sec.querySelector(`[data-prev="${x.dataset.amt}"]`); if (b && p && a > 0) p.textContent = `При выводе ${rub(a)} налог составит ${rub(withdrawTax(b, a))}; на кошелёк придёт ${rub(a)}, со счёта спишется ${rub(a + withdrawTax(b, a))}.`; }; });
  const trade = (key, side) => {
    const b = state.brokers.find((x) => x.key === key), cu = (document.querySelector(`[data-cur="${key}"]`) || {}).value, q = quotes[cu], qty = val(`[data-q="${key}"]`);
    if (!q) { msg = '⚠ Курс ещё не загружен: подождите несколько секунд.'; render(); return; }
    const f = fxFee(b), args = { cur: cu, qty, price: side === 'buy' ? q.ask : q.bid, feeRate: f.rate };
    if (side === 'buy') apply(buyFx(state, key, args), 'Куплено ' + qty + ' ' + cu + '.');
    else { const r = sellFx(state, key, args); apply(r, r.gain != null ? 'Продано ' + qty + ' ' + cu + ', результат ' + sg(r.gain) + (r.gain > 0 ? ': налог платите сами.' : '.') : ''); }
  };
  sec.querySelectorAll('[data-buy]').forEach((x) => { x.onclick = () => trade(x.dataset.buy, 'buy'); });
  sec.querySelectorAll('[data-sell]').forEach((x) => { x.onclick = () => trade(x.dataset.sell, 'sell'); });
  sec.querySelectorAll('[data-pay]').forEach((x) => { x.onclick = () => apply(paySelfTax(state, x.dataset.pay), 'Налог по валюте уплачен.'); });
  plugins.forEach((p) => { if (p.bind) p.bind(sec, c); });
  $('cabReset').onclick = () => { if (confirm('Стереть кабинет и начать заново со 100 000 ₽?')) { state = newState(); save(); msg = ''; render(); } };
}

async function mount() {
  const tabs = $('tabs'), main = document.querySelector('main');
  if (!tabs || !main || $('cabBtn')) return;
  const getJ = (p) => fetch(p, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  [fees, fxFees] = await Promise.all([getJ('config/fees.json'), getJ('config/fxfees.json')]);
  state = load();
  const sec = document.createElement('section'); sec.id = 'cabinet'; sec.className = 'tab'; main.appendChild(sec);
  const b = document.createElement('button'); b.id = 'cabBtn'; b.type = 'button'; b.textContent = 'Кабинет';
  const after = $('ogBtn') || tabs.querySelector('[data-tab="scan"]');
  if (after && after.nextSibling) tabs.insertBefore(b, after.nextSibling); else tabs.appendChild(b);
  b.onclick = (e) => {
    e.stopPropagation();
    main.querySelectorAll('.tab').forEach((t) => t.classList.remove('on'));
    tabs.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
    sec.classList.add('on'); b.classList.add('on'); msg = ''; render();
    if (!qInfo.t || Date.now() - qInfo.t > 60000) loadQuotes();
    plugins.forEach((p) => { if (p.onOpen) p.onOpen(ctx()); });
  };
  tabs.addEventListener('click', (e) => { if (e.target !== b && e.target.closest && e.target.closest('button')) { sec.classList.remove('on'); b.classList.remove('on'); } });
}
if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount(); }
