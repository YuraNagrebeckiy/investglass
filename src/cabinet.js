// Вкладка «Кабинет»: кошелёк, брокеры, завод и вывод денег с налогом, покупка и продажа валюты, модули бумаг (акции и другие через cabplug.js), общий портфель и журнал операций.
// Все операции проходят через core.commit(): проверка остатков, защита от повторного проведения, сохранение с резервной копией. Состояние хранится в этом браузере (профиль учитывается).
import { newState, addBroker, topUp, deposit, withdraw, taxOwed, maxWithdraw, withdrawTax, settleYear } from './engine/ledger.js';
import { CURRENCIES, quote, buyFx, sellFx, fxHoldings, selfTaxOwed, paySelfTax } from './engine/fxops.js';
import { commit, loadState, saveState, portfolio, migrate } from './engine/core.js';
import { withMeta, isFresh, describeTrade, ageText } from './engine/quotes.js';
import { plugins } from './cabplug.js';
import * as moex from './data/moex.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rub = (x) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x || 0) + ' ₽';
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + rub(Math.abs(x));
const num4 = (x) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 }).format(x || 0);
const uid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
let state = null, fees = null, fxFees = null, msg = '', quotes = {}, qInfo = { source: '', t: 0, err: '', at: 0 };

const save = () => { const r = saveState(localStorage, state); if (!r.ok) msg = '⚠ ' + r.error; };
const val = (sel) => parseFloat(String((document.querySelector(sel) || {}).value || '').replace(/\s/g, '').replace(',', '.'));
// Проведение результата операции через ядро. Каждое нажатие получает свой номер: повторная отправка той же операции отклоняется.
const apply = (r, ok, extra) => {
  const c = commit(state, r, { opId: uid() });
  if (c.error) { msg = '⚠ ' + c.error; } else { if (extra && c.state.ops[0]) Object.assign(c.state.ops[0], extra); state = c.state; msg = ok || ''; save(); }
  render();
};
const num = (id) => val('#' + id);
const amt = (key) => val(`[data-amt="${key}"]`);
const ctx = () => ({ getState: () => state, apply, ask: (t) => confirm(t), rerender: render, fees, fmt: { rub, sg, num4, esc } });

// Комиссия брокера за валюту: из config/fxfees.json, иначе ставка по акциям этого тарифа (с предупреждением).
function fxFee(b) {
  const own = fxFees && fxFees.brokers && fxFees.brokers[b.brokerId];
  if (own) return { rate: own.rate, verify: !!own.verify, note: own.source };
  const t = ((fees && fees.brokers) || []).find((x) => x.id === b.brokerId);
  return { rate: t ? t.brokerRate + (t.exchangeStock || 0) : 0.001, verify: true, note: 'ставка за валюту для этого тарифа не загружена: взята ставка по акциям, уточните у брокера' };
}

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

// Новый год у брокера: налог по итогам года проводится через ядро с постоянным номером, поэтому дважды не спишется.
function rollYears() {
  const y = new Date().getUTCFullYear();
  for (const b of state.brokers) {
    const r = settleYear(state, b.key);
    if (!r.state) continue;
    if (r.state.ops.length !== state.ops.length) { const c = commit(state, r, { opId: `year-${b.key}-${y}` }); if (!c.error) { state = c.state; save(); } } else state = r.state;
  }
}

function render() {
  const sec = $('cabinet'); if (!sec) return;
  rollYears();
  const list = (fees && fees.brokers) || [], held = fxHoldings(state, quotes), c = ctx();
  const priced = plugins.filter((p) => p.prices), prices = Object.assign({}, ...priced.map((p) => p.prices()));
  const extra = plugins.filter((p) => !p.prices && p.valueOf).reduce((a, p) => a + p.valueOf(state), 0);
  const m = portfolio(state, { quotes, prices, extra });
  const labels = { start: 'Старт', topup: 'Пополнение', deposit: 'Завод', withdraw: 'Вывод', tax: 'Налог', trade: 'Сделка', fxbuy: 'Покупка валюты', fxsell: 'Продажа валюты', selftax: 'Налог по валюте' };
  plugins.forEach((p) => Object.assign(labels, p.opLabels || {}));
  const free = list.filter((b) => b.id !== 'custom' && !state.brokers.some((x) => x.brokerId === b.id));
  const kpi = (t, v, cls = '') => `<div class="k"><small>${t}</small><b class="${cls}">${v}</b></div>`;
  const cls = (x) => (x > 0 ? 'good' : x < 0 ? 'bad' : '');
  const qWarn = CURRENCIES.filter((x) => quotes[x] && !quotes[x].live).map((x) => `Курс ${x} не биржевой (${quotes[x].src}): оценка портфеля и сделки по нему приблизительны.`);
  const years = Object.keys(state.selfTax || {}).filter((y) => selfTaxOwed(state, y) > 0);
  const qLine = Object.keys(quotes).length ? CURRENCIES.filter((x) => quotes[x]).map((x) => `${x}: покупка ${num4(quotes[x].ask)} ₽, продажа ${num4(quotes[x].bid)} ₽ (${quotes[x].live ? 'биржа, получен ' + ageText(Date.now() - quotes[x].fetched) : 'не биржевой, данные ' + (quotes[x].asOf ? ageText(Date.now() - quotes[x].asOf) : 'время неизвестно')})`).join('; ') + (qInfo.source ? '. Источник курса: ' + esc(qInfo.source) : '') + (qInfo.at ? ', обновлено ' + new Date(qInfo.at).toLocaleTimeString('ru-RU') : '') : (qInfo.t ? 'Курсы не загрузились: ' + esc(qInfo.err || 'нет ответа') : 'Курсы загружаются…');
  const bal = (o) => (o.bal ? Object.keys(o.bal.after).concat(Object.keys(o.bal.before)).filter((k, i, a) => a.indexOf(k) === i).map((k) => `${k.replace('STK:', '')} ${num4(o.bal.before[k] || 0)} → ${num4(o.bal.after[k] || 0)}`).join('; ') : '');
  sec.innerHTML = `<div class="card glass"><h2>Кабинет</h2>
  <p class="hint">Игровой счёт: всё считается как в жизни, но деньги виртуальные, реальные заявки не отправляются. Старт 100 000 ₽ в кошельке. Деньги нужно завести на счёт брокера, прежде чем покупать на них. При выводе брокер удерживает НДФЛ с прибыли по ценным бумагам; с валютных сделок налог платите сами. Облигации и крипта появятся в следующих обновлениях.</p>
  <h3>Общий капитал</h3>
  <div class="kpis">${kpi('Общая стоимость портфеля', rub(m.total))}${kpi('Свободные средства', rub(m.freeRub))}${kpi('Вложено в активы', rub(m.invested))}${kpi('Вложено извне', rub(m.external))}${kpi('Чистая прибыль', sg(m.net), cls(m.net))}${kpi('Доходность', (m.returnPct > 0 ? '+' : m.returnPct < 0 ? '−' : '') + Math.abs(m.returnPct).toFixed(2).replace('.', ',') + ' %', cls(m.returnPct))}</div>
  <div class="kpis">${kpi('Реализованная прибыль или убыток', sg(m.realized), cls(m.realized))}${kpi('Нереализованная', sg(m.unrealized), cls(m.unrealized))}${kpi('Комиссии', rub(m.fees))}${kpi('Налоги уплачены', rub(m.taxesPaid))}${kpi('Налоги к уплате', rub(m.taxesOwed))}</div>
  <p class="hint">Чистая прибыль = общая стоимость портфеля минус вложенное извне минус налоги, которые ещё предстоит заплатить. Каждая сумма считается один раз: деньги по валютам на счетах, валюта по цене продажи, бумаги по последней цене.</p>
  ${m.warnings.concat(qWarn).map((w) => `<div class="note">${esc(w)}</div>`).join('')}
  ${msg ? `<div class="note">${esc(msg)}</div>` : ''}
  <h3>Свободные средства по валютам</h3>
  <div class="scroll"><table><tr><th>Валюта</th><th>Остаток</th><th>Курс, ₽</th><th>В рублях</th><th>Доступно для сделок</th></tr>${m.rows.map((r) => `<tr><td>${esc(r.ccy)}</td><td>${num4(r.amount)}</td><td>${r.rate ? num4(r.rate) : 'нет курса'}</td><td>${rub(r.rub)}</td><td>${r.amount > 0 ? 'да' : 'нет'}</td></tr>`).join('')}</table></div>
  ${years.map((y) => `<div class="note">Налог по валютным сделкам за ${esc(y)} год: ${rub(selfTaxOwed(state, y))}. По правилам декларацию 3-НДФЛ подают до 30 апреля, налог платят до 15 июля следующего года. <button class="btn sm" data-pay="${esc(y)}">Оплатить из кошелька</button></div>`).join('')}
  <h3>Кошелёк (деньги вне брокера)</h3>
  <div class="kpis">${kpi('Рубли', rub(state.wallet.RUB))}</div>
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
  <h3>История операций</h3>
  ${state.ops.length ? `<div class="scroll"><table><tr><th>Дата</th><th>Операция</th><th>Брокер</th><th>Сумма, ₽</th><th>Комиссия</th><th>Остатки до → после</th><th>Комментарий</th></tr>${state.ops.slice(0, 100).map((o) => `<tr><td>${esc(new Date(o.ts).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }))}</td><td>${esc(labels[o.type] || o.type)}</td><td>${esc(o.broker || '')}</td><td>${sg(o.amount)}</td><td>${o.fee ? rub(o.fee) : ''}</td><td><small>${esc(bal(o))}</small></td><td>${esc(o.note || '')}</td></tr>`).join('')}</table></div>` : ''}
  <div class="row"><button class="btn sm ghost" id="cabReset">Начать с нуля (100 000 ₽)</button></div>
  <div class="note">Это учебная симуляция, не налоговая консультация. Реальный порядок удержания налога зависит от договора с брокером.</div></div>`;
  $('cabTopGo').onclick = () => apply(topUp(state, num('cabTop')), 'Кошелёк пополнен.');
  const bg = $('cabBrkGo'); if (bg) bg.onclick = () => { const id = $('cabBrk').value, b = list.find((x) => x.id === id); apply(addBroker(state, { brokerId: id, name: b ? b.name : id }), 'Брокер добавлен.'); };
  sec.querySelectorAll('[data-dep]').forEach((x) => { x.onclick = () => apply(deposit(state, x.dataset.dep, amt(x.dataset.dep)), 'Деньги заведены на счёт брокера.'); });
  sec.querySelectorAll('[data-wd]').forEach((x) => { x.onclick = () => { const r = withdraw(state, x.dataset.wd, amt(x.dataset.wd)); apply(r, r.tax != null ? (r.tax > 0 ? 'Выведено, брокер удержал налог ' + rub(r.tax) + '.' : 'Выведено, налог не удерживался.') : ''); }; });
  sec.querySelectorAll('[data-amt]').forEach((x) => { x.oninput = () => { const b = state.brokers.find((q) => q.key === x.dataset.amt), a = parseFloat(x.value), p = sec.querySelector(`[data-prev="${x.dataset.amt}"]`); if (b && p && a > 0) p.textContent = `При выводе ${rub(a)} налог составит ${rub(withdrawTax(b, a))}; на кошелёк придёт ${rub(a)}, со счёта спишется ${rub(a + withdrawTax(b, a))}.`; }; });
  let tradeBusy = false;
  const trade = async (key, side) => {
    if (tradeBusy) return;
    tradeBusy = true;
    try {
      const b = state.brokers.find((x) => x.key === key), cu = (document.querySelector(`[data-cur="${key}"]`) || {}).value, qty = val(`[data-q="${key}"]`);
      if (!(qty > 0)) { msg = '⚠ Укажите количество валюты.'; render(); return; }
      if (!isFresh(quotes[cu])) await fetchQuotes();
      const q = quotes[cu];
      if (!isFresh(q)) { msg = '⚠ Актуальный курс не загрузился, сделка невозможна: проверьте связь и повторите.'; render(); return; }
      const f = fxFee(b), d = describeTrade({ side, cur: cu, qty, q, feeRate: f.rate });
      if (!confirm(d.text)) { msg = 'Сделка отменена.'; render(); return; }
      const args = { cur: cu, qty, price: d.price, feeRate: f.rate }, extra = { src: q.src, live: q.live, rateAt: q.asOf };
      if (side === 'buy') apply(buyFx(state, key, args), 'Куплено ' + qty + ' ' + cu + '.', extra);
      else { const r = sellFx(state, key, args); apply(r, r.gain != null ? 'Продано ' + qty + ' ' + cu + ', результат ' + sg(r.gain) + (r.gain > 0 ? ': налог платите сами.' : '.') : '', extra); }
    } finally { tradeBusy = false; }
  };
  sec.querySelectorAll('[data-buy]').forEach((x) => { x.onclick = () => trade(x.dataset.buy, 'buy'); });
  sec.querySelectorAll('[data-sell]').forEach((x) => { x.onclick = () => trade(x.dataset.sell, 'sell'); });
  sec.querySelectorAll('[data-pay]').forEach((x) => { x.onclick = () => apply(paySelfTax(state, x.dataset.pay), 'Налог по валюте уплачен.'); });
  plugins.forEach((p) => { if (p.bind) p.bind(sec, c); });
  $('cabReset').onclick = () => { if (confirm('Стереть кабинет и начать заново со 100 000 ₽?')) { state = migrate(newState()); save(); msg = ''; render(); } };
}

async function mount() {
  const tabs = $('tabs'), main = document.querySelector('main');
  if (!tabs || !main || $('cabBtn')) return;
  const getJ = (p) => fetch(p, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  [fees, fxFees] = await Promise.all([getJ('config/fees.json'), getJ('config/fxfees.json')]);
  const ld = loadState(localStorage, newState);
  state = ld.state;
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
