// Вкладка «Кабинет»: кошелёк, брокеры, завод и вывод денег с налогом, остатки по валютам, общий портфель и журнал операций.
// Покупка и продажа валюты находится в разделе «Валюты». Все операции проходят через общее хранилище ledgerstore.js (core.commit(): проверка остатков, защита от повтора, резервная копия).
// Кнопка «Начать с нуля» возвращает 100 000 ₽ и стирает историю журнала сделок.
// Вид компактный: сверху общий обзор, карточки брокеров, курсы, валюты и история раскрываются; что раскрыто, помнится между перерисовками (ig_cab_open).
import { newState, addBroker, topUp, deposit, withdraw, taxOwed, maxWithdraw, withdrawTax, settleYear } from './engine/ledger.js';
import { CURRENCIES, quote, fxHoldings, selfTaxOwed, paySelfTax } from './engine/fxops.js';
import { loadState, portfolio } from './engine/core.js';
import { withMeta, ageText } from './engine/quotes.js';
import { addCryptoBroker, tradeHoldings } from './engine/tradeops.js';
import { store } from './ledgerstore.js';
import { tradePrices } from './jsync.js';
import * as journal from './journal.js';
import { plugins } from './cabplug.js';
import * as moex from './data/moex.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rub = (x) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x || 0) + ' ₽';
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + rub(Math.abs(x));
const num4 = (x) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 }).format(x || 0);
let state = null, fees = null, fxFees = null, msg = '', quotes = {}, qInfo = { source: '', t: 0, err: '', at: 0 };

// Что раскрыто: хранится в браузере, чтобы карточки не схлопывались при каждой перерисовке.
const OPENKEY = 'ig_cab_open';
const openSet = (() => { try { return new Set(JSON.parse(localStorage.getItem(OPENKEY)) || []); } catch { return new Set(); } })();
const saveOpen = () => { try { localStorage.setItem(OPENKEY, JSON.stringify([...openSet])); } catch { /* нет места */ } };
const det = (key, summary, body, cls = '') => `<details class="${cls}" data-od="${esc(key)}"${openSet.has(key) ? ' open' : ''}><summary style="cursor:pointer">${summary}</summary>${body}</details>`;

const val = (sel) => parseFloat(String((document.querySelector(sel) || {}).value || '').replace(/\s/g, '').replace(',', '.'));
// Проведение операции: fn получает свежее состояние из хранилища, ok это сообщение или функция от результата.
const act = (fn, ok) => {
  const c = store.run(fn);
  msg = c.error ? '⚠ ' + c.error : typeof ok === 'function' ? ok(c) : ok || '';
  render();
};
const num = (id) => val('#' + id);
const amt = (key) => val(`[data-amt="${key}"]`);
const ctx = () => ({ getState: () => store.read(), apply: (res, ok) => act(() => res, ok), ask: (t) => confirm(t), rerender: render, fees, fmt: { rub, sg, num4, esc } });

async function fetchQuotes() {
  const spread = (fxFees && fxFees.spread) || 0.0002;
  await Promise.all(CURRENCIES.map(async (c) => {
    try {
      const r = await moex.fx(c, '1d'), last = r.candles[r.candles.length - 1];
      if (last && last.c > 0) { quotes[c] = withMeta(quote(last.c, spread), { source: r.source, asOf: last.t * 1000 }); qInfo.source = r.source; qInfo.at = Date.now(); }
    } catch (e) { qInfo.err = e.message; }
  }));
  qInfo.t = Date.now();
}
async function loadQuotes() { await fetchQuotes(); render(); }

// Новый год у брокера: налог по итогам года проводится с постоянным номером, поэтому дважды не спишется.
function rollYears() {
  const y = new Date().getUTCFullYear();
  for (const b of state.brokers) {
    const r = settleYear(state, b.key);
    if (!r.state) continue;
    if (r.state.ops.length !== state.ops.length) { const c = store.run(() => r, { opId: `year-${b.key}-${y}` }); state = store.read(); if (c.error) continue; } else state = r.state;
  }
}

function render() {
  const sec = $('cabinet'); if (!sec) return;
  state = store.read();
  rollYears();
  const list = (fees && fees.brokers) || [], held = fxHoldings(state, quotes), c = ctx();
  const priced = plugins.filter((p) => p.prices), prices = Object.assign({}, ...priced.map((p) => p.prices()));
  const trades = tradeHoldings(state, tradePrices, quotes), tradesValue = trades.reduce((a, h) => a + h.value, 0), tradesPnl = trades.reduce((a, h) => a + (h.pnl || 0), 0);
  const extra = plugins.filter((p) => !p.prices && p.valueOf).reduce((a, p) => a + p.valueOf(state), 0) + tradesValue;
  const m = portfolio(state, { quotes, prices, extra, extraPnl: tradesPnl });
  const cryptoList = Object.entries((fees && fees.crypto) || {}).map(([id, o]) => ({ id, name: (o && o.name) || id }));
  const labels = { start: 'Старт', topup: 'Пополнение', deposit: 'Завод', withdraw: 'Вывод', tax: 'Налог', trade: 'Сделка', fxbuy: 'Покупка валюты', fxsell: 'Продажа валюты', selftax: 'Налог по валюте', tradeopen: 'Покупка (журнал)', tradeclose: 'Закрытие сделки' };
  plugins.forEach((p) => Object.assign(labels, p.opLabels || {}));
  const free = list.filter((b) => b.id !== 'custom' && !state.brokers.some((x) => x.brokerId === b.id));
  const kpi = (t, v, cls = '') => `<div class="k"><small>${t}</small><b class="${cls}">${v}</b></div>`;
  const cls = (x) => (x > 0 ? 'good' : x < 0 ? 'bad' : '');
  const qWarn = CURRENCIES.filter((x) => quotes[x] && !quotes[x].live).map((x) => `Курс ${x} не биржевой (${quotes[x].src}): оценка портфеля и сделки по нему приблизительны.`);
  const years = Object.keys(state.selfTax || {}).filter((y) => selfTaxOwed(state, y) > 0);
  const qLine = Object.keys(quotes).length ? CURRENCIES.filter((x) => quotes[x]).map((x) => `${x}: покупка ${num4(quotes[x].ask)} ₽, продажа ${num4(quotes[x].bid)} ₽ (${quotes[x].live ? 'биржа, получен ' + ageText(Date.now() - quotes[x].fetched) : 'не биржевой, данные ' + (quotes[x].asOf ? ageText(Date.now() - quotes[x].asOf) : 'время неизвестно')})`).join('; ') + (qInfo.source ? '. Источник курса: ' + esc(qInfo.source) : '') + (qInfo.at ? ', обновлено ' + new Date(qInfo.at).toLocaleTimeString('ru-RU') : '') : (qInfo.t ? 'Курсы не загрузились: ' + esc(qInfo.err || 'нет ответа') : 'Курсы загружаются…');
  const bal = (o) => (o.bal ? Object.keys(o.bal.after).concat(Object.keys(o.bal.before)).filter((k, i, a) => a.indexOf(k) === i).map((k) => `${k.replace('STK:', '').replace(/^POS:.*/, 'в сделке')} ${num4(o.bal.before[k] || 0)} → ${num4(o.bal.after[k] || 0)}`).join('; ') : '');
  const help = '<p class="hint">Игровой счёт: всё считается как в жизни, но деньги виртуальные, реальные заявки не отправляются. Старт 100 000 ₽ в кошельке. Деньги нужно завести на счёт брокера, прежде чем покупать на них. При выводе брокер удерживает НДФЛ с прибыли по ценным бумагам; с валютных сделок налог платите сами. Облигации появятся в следующем обновлении. Крипта, акции, фонды и металлы покупаются в разделе «Анализ» по кнопке «Купить», валюта в разделе «Валюты».</p>';
  const more = `<div class="kpis">${kpi('Вложено извне', rub(m.external))}${kpi('Реализованная прибыль или убыток', sg(m.realized), cls(m.realized))}${kpi('Нереализованная', sg(m.unrealized), cls(m.unrealized))}${kpi('Комиссии', rub(m.fees))}${kpi('Налоги уплачены', rub(m.taxesPaid))}${kpi('Налоги к уплате', rub(m.taxesOwed))}</div><p class="hint">Чистая прибыль = общая стоимость портфеля минус вложенное извне минус налоги, которые ещё предстоит заплатить. Каждая сумма считается один раз: деньги по валютам на счетах, валюта по цене продажи, бумаги по последней цене.</p>`;
  const fxTable = `<div class="scroll"><table><tr><th>Валюта</th><th>Остаток</th><th>Курс, ₽</th><th>В рублях</th><th>Доступно для сделок</th></tr>${m.rows.map((r) => `<tr><td>${esc(r.ccy)}</td><td>${num4(r.amount)}</td><td>${r.rate ? num4(r.rate) : 'нет курса'}</td><td>${rub(r.rub)}</td><td>${r.amount > 0 ? 'да' : 'нет'}</td></tr>`).join('')}</table></div>`;
  const addBrk = (free.length || (!state.brokers.some((b) => b.kind === 'crypto') && cryptoList.length)) ? det('addbrk', 'Добавить брокера', `${free.length ? `<div class="row"><select id="cabBrk" style="max-width:320px">${free.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select><button class="btn sm" id="cabBrkGo">Добавить брокера</button></div>` : ''}
  ${!state.brokers.some((b) => b.kind === 'crypto') && cryptoList.length ? `<div class="row"><select id="cabCry" style="max-width:320px">${cryptoList.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select><button class="btn sm" id="cabCryGo">Добавить брокера по крипте</button></div><p class="hint">Брокер по крипте один: на его счёте рубли и доллары (USDT равен USD). Рубли заводите на счёт здесь, доллары покупайте в разделе «Валюты» на этот счёт, крипта покупается в «Анализе».</p>` : ''}`) : '';
  const brokerCard = (b) => {
    const owed = taxOwed(b), hs = held.filter((h) => h.key === b.key), ps = trades.filter((h) => h.key === b.key);
    const inTrades = ps.reduce((a, h) => a + (h.value || 0), 0), inFx = hs.reduce((a, h) => a + (h.value || 0), 0);
    const head = `<b>${esc(b.name)}</b>${b.kind === 'crypto' ? ' <small>(брокер по крипте)</small>' : ''} <small>на счёте ${rub(b.cash.RUB)}${b.kind === 'crypto' || b.cash.USD ? ' · ' + num4(b.cash.USD || 0) + ' USD' : ''}${ps.length ? ' · в сделках ' + rub(inTrades) + ' (' + ps.length + ')' : ''}${hs.length ? ' · валюта ' + rub(inFx) : ''} · результат ${b.year}: ${sg(b.realizedYtd)}</small>`;
    const body = `<div class="kpis">${kpi('Рубли на счёте', rub(b.cash.RUB))}${b.kind === 'crypto' || b.cash.USD ? kpi('USD (USDT)', num4(b.cash.USD || 0)) : ''}${kpi('Заведено', rub(b.deposited))}${kpi('Выведено', rub(b.withdrawn))}${kpi('Результат по бумагам за ' + b.year, sg(b.realizedYtd))}${kpi('Налог к удержанию', rub(owed))}</div>
    <div class="row"><input data-amt="${esc(b.key)}" type="number" inputmode="decimal" step="any" min="0" placeholder="Сумма, ₽" style="max-width:200px"><button class="btn sm" data-dep="${esc(b.key)}">Завести</button><button class="btn sm ghost" data-wd="${esc(b.key)}">Вывести</button></div>
    <p class="hint" data-prev="${esc(b.key)}">Можно вывести не больше ${rub(maxWithdraw(b))}: остаток за вычетом налога. Выводятся только рубли: валюту и бумаги сначала нужно продать.</p>
    <h3 style="margin-top:12px">Валюта</h3>
    <p class="hint">Покупка и продажа валюты находится в разделе «Валюты».</p>
    ${hs.length ? `<div class="scroll"><table><tr><th>Валюта</th><th>Количество</th><th>Средняя цена</th><th>Стоит сейчас</th><th>Результат</th></tr>${hs.map((h) => `<tr><td>${h.cur}</td><td>${num4(h.qty)}</td><td>${h.avg ? num4(h.avg) + ' ₽' : '—'}</td><td>${h.value != null ? rub(h.value) : '—'}</td><td>${h.pnl != null ? sg(h.pnl) : '—'}</td></tr>`).join('')}</table></div>` : '<p class="hint">Валюты на этом счёте пока нет.</p>'}
    ${ps.length ? `<h3 style="margin-top:12px">Открытые сделки</h3><div class="scroll"><table><tr><th>Актив</th><th>Напр.</th><th>Вход</th><th>Цена сейчас</th><th>Маржа</th><th>Стоит, ₽</th><th>Результат, ₽</th></tr>${ps.map((h) => `<tr><td>${esc(h.symbol)}</td><td>${h.dir === 'short' ? 'Short' : 'Long'}</td><td>${num4(h.entry)}</td><td>${h.price ? num4(h.price) : '—'}</td><td>${num4(h.margin)} ${h.cur === 'USD' ? 'USD' : '₽'}</td><td>${rub(h.value)}</td><td>${h.pnl != null ? sg(h.pnl) : '—'}</td></tr>`).join('')}</table></div>` : ''}
    ${plugins.map((p) => (p.brokerHtml ? p.brokerHtml(b, c) : '')).join('')}`;
    return det('b:' + b.key, head, body, 'card glass');
  };
  const opsTable = state.ops.length ? `<div class="scroll"><table><tr><th>Дата</th><th>Операция</th><th>Брокер</th><th>Сумма, ₽</th><th>Комиссия</th><th>Остатки до → после</th><th>Комментарий</th></tr>${state.ops.slice(0, 100).map((o) => `<tr><td>${esc(new Date(o.ts).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }))}</td><td>${esc(labels[o.type] || o.type)}</td><td>${esc(o.broker || '')}</td><td>${sg(o.amount)}</td><td>${o.fee ? rub(o.fee) : ''}</td><td><small>${esc(bal(o))}</small></td><td>${esc(o.note || '')}</td></tr>`).join('')}</table></div>` : '<p class="hint">Операций пока нет.</p>';
  sec.innerHTML = `<div class="card glass"><h2>Кабинет</h2>
  <p class="hint">Игровой счёт: деньги виртуальные, реальные заявки не отправляются.</p>
  ${det('help', 'Как это работает', help)}
  <h3>Общий обзор</h3>
  <div class="kpis">${kpi('Общая стоимость портфеля', rub(m.total))}${kpi('Свободные средства', rub(m.freeRub))}${kpi('Вложено в активы', rub(m.invested))}${kpi('Чистая прибыль', sg(m.net), cls(m.net))}${kpi('Доходность', (m.returnPct > 0 ? '+' : m.returnPct < 0 ? '−' : '') + Math.abs(m.returnPct).toFixed(2).replace('.', ',') + ' %', cls(m.returnPct))}${kpi('Кошелёк (вне брокера)', rub(state.wallet.RUB))}</div>
  ${det('more', 'Подробнее: прибыль, комиссии, налоги', more)}
  ${m.warnings.concat(qWarn).map((w) => `<div class="note">${esc(w)}</div>`).join('')}
  ${msg ? `<div class="note">${esc(msg)}</div>` : ''}
  ${years.map((y) => `<div class="note">Налог по валютным сделкам за ${esc(y)} год: ${rub(selfTaxOwed(state, y))}. По правилам декларацию 3-НДФЛ подают до 30 апреля, налог платят до 15 июля следующего года. <button class="btn sm" data-pay="${esc(y)}">Оплатить из кошелька</button></div>`).join('')}
  <div class="row"><input id="cabTop" type="number" inputmode="decimal" step="any" min="0" placeholder="Сколько добавить в кошелёк, ₽" style="max-width:240px"><button class="btn sm" id="cabTopGo">Добавить деньги</button></div>
  ${det('fx', 'Свободные средства по валютам', fxTable)}
  <h3>Брокеры</h3>
  ${state.brokers.length ? '' : '<p class="hint">Брокеров пока нет. Добавьте того, у кого у вас реальный счёт: комиссии и тарифы будут считаться по нему.</p>'}
  ${state.brokers.map(brokerCard).join('')}
  ${addBrk}
  ${state.brokers.length ? det('rates', 'Курсы валют', `<p class="hint">${qLine}. Покупка идёт по цене продавца, продажа по цене покупателя: разница плюс комиссия — ваша цена входа в сделку.</p>`) : ''}
  ${det('ops', `История операций (${state.ops.length})`, opsTable)}
  <div class="row"><button class="btn sm ghost" id="cabReset">Начать с нуля (100 000 ₽, журнал очищается)</button></div>
  <div class="note">Это учебная симуляция, не налоговая консультация. Реальный порядок удержания налога зависит от договора с брокером.</div></div>`;
  sec.querySelectorAll('details[data-od]').forEach((d) => { d.addEventListener('toggle', () => { if (d.open) openSet.add(d.dataset.od); else openSet.delete(d.dataset.od); saveOpen(); }); });
  $('cabTopGo').onclick = () => act((s) => topUp(s, num('cabTop')), 'Кошелёк пополнен.');
  const bg = $('cabBrkGo'); if (bg) bg.onclick = () => { const id = $('cabBrk').value, b = list.find((x) => x.id === id); act((s) => addBroker(s, { brokerId: id, name: b ? b.name : id }), 'Брокер добавлен.'); };
  const cg = $('cabCryGo'); if (cg) cg.onclick = () => { const id = $('cabCry').value, o = cryptoList.find((x) => x.id === id); act((s) => addCryptoBroker(s, { brokerId: id, name: o ? o.name : id }), 'Брокер по крипте добавлен.'); };
  sec.querySelectorAll('[data-dep]').forEach((x) => { x.onclick = () => act((s) => deposit(s, x.dataset.dep, amt(x.dataset.dep)), 'Деньги заведены на счёт брокера.'); });
  sec.querySelectorAll('[data-wd]').forEach((x) => { x.onclick = () => act((s) => withdraw(s, x.dataset.wd, amt(x.dataset.wd)), (c) => (c.tax > 0 ? 'Выведено, брокер удержал налог ' + rub(c.tax) + '.' : 'Выведено, налог не удерживался.')); });
  sec.querySelectorAll('[data-amt]').forEach((x) => { x.oninput = () => { const b = state.brokers.find((q) => q.key === x.dataset.amt), a = parseFloat(x.value), p = sec.querySelector(`[data-prev="${x.dataset.amt}"]`); if (b && p && a > 0) p.textContent = `При выводе ${rub(a)} налог составит ${rub(withdrawTax(b, a))}; на кошелёк придёт ${rub(a)}, со счёта спишется ${rub(a + withdrawTax(b, a))}.`; }; });
  sec.querySelectorAll('[data-pay]').forEach((x) => { x.onclick = () => act((s) => paySelfTax(s, x.dataset.pay), 'Налог по валюте уплачен.'); });
  plugins.forEach((p) => { if (p.bind) p.bind(sec, c); });
  $('cabReset').onclick = () => { if (confirm('Начать с нуля? Кабинет вернётся к 100 000 ₽, а вся история журнала сделок будет удалена безвозвратно.')) { store.reset(['ig_journal']); const jt = $('jTbl'); if (jt) journal.render(jt); msg = 'Начато с нуля: 100 000 ₽, журнал очищен.'; render(); } };
}

async function mount() {
  const tabs = $('tabs'), main = document.querySelector('main');
  if (!tabs || !main || $('cabBtn')) return;
  const getJ = (p) => fetch(p, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  [fees, fxFees] = await Promise.all([getJ('config/fees.json'), getJ('config/fxfees.json')]);
  const ld = loadState(localStorage, newState);
  state = ld.state;
  window.addEventListener('ig-ledger', () => { if ($('cabinet') && $('cabinet').classList.contains('on')) render(); });
  if (ld.restored) msg = '⚠ Основная запись кабинета повреждена, восстановлена резервная копия.';
  const sec = document.createElement('section'); sec.id = 'cabinet'; sec.className = 'tab'; main.appendChild(sec);
  const b = document.createElement('button'); b.id = 'cabBtn'; b.type = 'button'; b.textContent = 'Кабинет';
  const after = $('ogBtn') || tabs.querySelector('[data-tab="scan"]');
  if (after && after.nextSibling) tabs.insertBefore(b, after.nextSibling); else tabs.appendChild(b);
  b.onclick = (e) => {
    e.stopPropagation();
    main.querySelectorAll('.tab').forEach((t) => t.classList.remove('on'));
    tabs.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
    sec.classList.add('on'); b.classList.add('on'); render();
    if (!qInfo.t || Date.now() - qInfo.t > 60000) loadQuotes();
    plugins.forEach((p) => { if (p.onOpen) p.onOpen(ctx()); });
  };
  tabs.addEventListener('click', (e) => { if (e.target !== b && e.target.closest && e.target.closest('button')) { sec.classList.remove('on'); b.classList.remove('on'); } });
}
if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount(); }
