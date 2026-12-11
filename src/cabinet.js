// Вкладка «Кабинет»: кошелёк, брокеры, завод и вывод денег с налогом, сводка и журнал операций. Состояние хранится в этом браузере (профиль учитывается).
import { newState, addBroker, topUp, deposit, withdraw, summary, taxOwed, maxWithdraw, withdrawTax, settleYear } from './engine/ledger.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rub = (x) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x || 0) + ' ₽';
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + rub(Math.abs(x));
const KEY = 'ig_cabinet';
let state = null, fees = null, msg = '';

const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1) return s; } catch { /* нет данных */ } return newState(); };
const save = () => localStorage.setItem(KEY, JSON.stringify(state));
const num = (id) => parseFloat(String(($(id) || {}).value || '').replace(/\s/g, '').replace(',', '.'));
const apply = (r, ok) => { if (r.error) { msg = '⚠ ' + r.error; } else { state = r.state; save(); msg = ok || ''; } render(); };

function render() {
  const sec = $('cabinet'); if (!sec) return;
  for (const b of state.brokers) { const r = settleYear(state, b.key); if (r.state && !r.error) state = r.state; }
  const m = summary(state), list = (fees && fees.brokers) || [];
  const free = list.filter((b) => b.id !== 'custom' && !state.brokers.some((x) => x.brokerId === b.id));
  const kpi = (t, v, cls = '') => `<div class="k"><small>${t}</small><b class="${cls}">${v}</b></div>`;
  sec.innerHTML = `<div class="card glass"><h2>Кабинет</h2>
  <p class="hint">Игровой счёт: всё считается как в жизни, но деньги виртуальные. Старт 100 000 ₽ в кошельке. Деньги нужно завести на счёт брокера, прежде чем покупать на них; при выводе брокер удерживает НДФЛ с прибыли. Купить валюту, облигации, акции и крипту можно будет в следующих обновлениях, сейчас работают кошелёк, брокеры, завод и вывод.</p>
  <div class="kpis">${kpi('Весь капитал', rub(m.capital))}${kpi('Вложено извне', rub(m.external))}${kpi('Налог удержан', rub(m.taxPaid))}${kpi('Налог к удержанию', rub(m.owed))}${kpi('Чистая прибыль', sg(m.net), m.net > 0 ? 'good' : m.net < 0 ? 'bad' : '')}</div>
  <p class="hint">Чистая прибыль = весь капитал минус налог, который брокер ещё удержит, минус вложенное извне.</p>
  ${msg ? `<div class="note">${esc(msg)}</div>` : ''}
  <h3>Кошелёк (деньги вне брокера)</h3>
  <div class="kpis">${kpi('Рубли', rub(m.wallet))}</div>
  <div class="row"><input id="cabTop" type="number" inputmode="decimal" step="any" min="0" placeholder="Сколько добавить, ₽" style="max-width:220px"><button class="btn sm" id="cabTopGo">Добавить деньги</button></div>
  <h3>Брокеры</h3>
  ${state.brokers.length ? '' : '<p class="hint">Брокеров пока нет. Добавьте того, у кого у вас реальный счёт: комиссии и тарифы будут считаться по нему.</p>'}
  ${free.length ? `<div class="row"><select id="cabBrk" style="max-width:320px">${free.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select><button class="btn sm" id="cabBrkGo">Добавить брокера</button></div>` : ''}
  ${state.brokers.map((b) => {
    const owed = taxOwed(b);
    return `<div class="card glass" style="margin:8px 0"><b>${esc(b.name)}</b>
    <div class="kpis">${kpi('Рубли на счёте', rub(b.cash.RUB))}${kpi('Заведено', rub(b.deposited))}${kpi('Выведено', rub(b.withdrawn))}${kpi('Результат сделок за ' + b.year, sg(b.realizedYtd))}${kpi('Налог к удержанию', rub(owed))}</div>
    <div class="row"><input data-amt="${esc(b.key)}" type="number" inputmode="decimal" step="any" min="0" placeholder="Сумма, ₽" style="max-width:200px"><button class="btn sm" data-dep="${esc(b.key)}">Завести</button><button class="btn sm ghost" data-wd="${esc(b.key)}">Вывести</button></div>
    <p class="hint" data-prev="${esc(b.key)}">Можно вывести не больше ${rub(maxWithdraw(b))}: остаток за вычетом налога. Налог берётся только из рублей.</p></div>`;
  }).join('')}
  <h3>Операции</h3>
  ${state.ops.length ? `<div class="scroll"><table><tr><th>Дата</th><th>Операция</th><th>Брокер</th><th>Сумма</th><th>Комментарий</th></tr>${state.ops.slice(0, 100).map((o) => `<tr><td>${esc(new Date(o.ts).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }))}</td><td>${esc({ start: 'Старт', topup: 'Пополнение', deposit: 'Завод', withdraw: 'Вывод', tax: 'Налог', trade: 'Сделка' }[o.type] || o.type)}</td><td>${esc(o.broker || '')}</td><td>${sg(o.amount)}</td><td>${esc(o.note || '')}</td></tr>`).join('')}</table></div>` : ''}
  <div class="row"><button class="btn sm ghost" id="cabReset">Начать с нуля (100 000 ₽)</button></div>
  <div class="note">Это учебная симуляция, не налоговая консультация. Реальный порядок удержания налога зависит от договора с брокером.</div></div>`;
  $('cabTopGo').onclick = () => apply(topUp(state, num('cabTop')), 'Кошелёк пополнен.');
  const bg = $('cabBrkGo'); if (bg) bg.onclick = () => { const id = $('cabBrk').value, b = list.find((x) => x.id === id); apply(addBroker(state, { brokerId: id, name: b ? b.name : id }), 'Брокер добавлен.'); };
  sec.querySelectorAll('[data-dep]').forEach((x) => { x.onclick = () => apply(deposit(state, x.dataset.dep, num2(sec, x.dataset.dep)), 'Деньги заведены на счёт брокера.'); });
  sec.querySelectorAll('[data-wd]').forEach((x) => { x.onclick = () => { const r = withdraw(state, x.dataset.wd, num2(sec, x.dataset.wd)); apply(r, r.tax != null ? (r.tax > 0 ? 'Выведено, брокер удержал налог ' + rub(r.tax) + '.' : 'Выведено, налог не удерживался.') : ''); }; });
  sec.querySelectorAll('[data-amt]').forEach((x) => { x.oninput = () => { const b = state.brokers.find((q) => q.key === x.dataset.amt), a = parseFloat(x.value), p = sec.querySelector(`[data-prev="${x.dataset.amt}"]`); if (b && p && a > 0) p.textContent = `При выводе ${rub(a)} налог составит ${rub(withdrawTax(b, a))}; на кошелёк придёт ${rub(a)}, со счёта спишется ${rub(a + withdrawTax(b, a))}.`; }; });
  $('cabReset').onclick = () => { if (confirm('Стереть кабинет и начать заново со 100 000 ₽?')) { state = newState(); save(); msg = ''; render(); } };
}
const num2 = (sec, key) => parseFloat(String((sec.querySelector(`[data-amt="${key}"]`) || {}).value || '').replace(',', '.'));

async function mount() {
  const tabs = $('tabs'), main = document.querySelector('main');
  if (!tabs || !main || $('cabBtn')) return;
  fees = await fetch('config/fees.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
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
  };
  tabs.addEventListener('click', (e) => { if (e.target !== b && e.target.closest && e.target.closest('button')) { sec.classList.remove('on'); b.classList.remove('on'); } });
}
if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount(); }
