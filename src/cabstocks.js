// Модуль «Акции» для кабинета: список бумаг Мосбиржи, покупка и продажа лотами с комиссией тарифа, позиции с результатом.
// Цены берутся с биржи; если биржа недоступна и список взят из сохранённой копии, это видно в интерфейсе, а каждая сделка требует подтверждения с итогом.
import { register } from './cabplug.js';
import { buyStock, sellStock, stockHoldings, stockValue } from './engine/stockops.js';
import * as moex from './data/moex.js';

let list = [], byId = new Map(), loadedAt = 0, err = '', loading = false, isLive = false, busy = false;

const prices = () => Object.fromEntries([...byId].map(([k, v]) => [k, v.price]));

async function load(ctx, silent = false) {
  if (loading || (!silent && Date.now() - loadedAt < 60000)) return;
  loading = true;
  try {
    let r, live = true;
    try { r = await moex.stocks([1, 2, 3], { live: true }); } catch { r = await moex.stocks([1, 2, 3]); live = false; }
    list = r.filter((x) => x.price > 0 && x.lot > 0).slice(0, 400);
    byId = new Map(list.map((x) => [x.id, x]));
    isLive = live; err = '';
  } catch (e) { err = e.message; }
  loadedAt = Date.now(); loading = false;
  if (!silent) ctx.rerender();
}

// Комиссия за сделку с акцией: брокер плюс биржа по тарифу из config/fees.json.
function fee(b, fees) {
  const t = ((fees && fees.brokers) || []).find((x) => x.id === b.brokerId);
  if (!t) return { rate: 0.003, verify: true, monthly: 0 };
  return { rate: t.brokerRate + (t.exchangeStock || 0), verify: !!t.verify, monthly: t.monthlyFee || 0 };
}

function brokerHtml(b, ctx) {
  const { rub, sg, num4, esc } = ctx.fmt, st = ctx.getState(), f = fee(b, ctx.fees), hs = stockHoldings(st, prices()).filter((h) => h.key === b.key);
  const status = list.length ? (isLive ? '' : '<p class="hint">⚠ Цены акций не с биржи, а из сохранённой копии: реальная цена может отличаться. Каждая сделка потребует отдельного подтверждения.</p>') : (err ? `<p class="hint">Список акций не загрузился: ${esc(err)}</p>` : '<p class="hint">Список акций загружается…</p>');
  return `<h3 style="margin-top:12px">Акции</h3>
  <p class="hint">Комиссия за сделку ${(f.rate * 100).toFixed(3).replace('.', ',')} % (брокер и биржа)${f.verify ? ', сверьте с вашим тарифом' : ''}. Цена исполнения: последняя цена биржи, без проскальзывания. Заявка кратна лоту. Ежемесячная плата тарифа и минимальная комиссия за поручение пока не учитываются.</p>
  ${status}
  ${hs.length ? `<div class="scroll"><table><tr><th>Бумага</th><th>Штук</th><th>Средняя цена</th><th>Цена сейчас</th><th>Стоит</th><th>Результат</th></tr>${hs.map((h) => `<tr><td>${esc(h.id)} <small>${esc(h.name)}</small></td><td>${num4(h.qty)}</td><td>${num4(h.avg)} ₽</td><td>${h.price ? num4(h.price) + ' ₽' : '—'}</td><td>${rub(h.value)}</td><td>${h.pnl != null ? sg(h.pnl) : '—'}</td></tr>`).join('')}</table></div>` : '<p class="hint">Акций на этом счёте пока нет.</p>'}
  <datalist id="stk_${esc(b.key)}">${list.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</datalist>
  <div class="row"><input list="stk_${esc(b.key)}" data-sid="${esc(b.key)}" placeholder="Тикер, например SBER" style="max-width:190px"><input data-slots="${esc(b.key)}" type="number" inputmode="numeric" min="1" step="1" placeholder="Лотов" style="max-width:110px"><button class="btn sm" data-sbuy="${esc(b.key)}">Купить</button><button class="btn sm ghost" data-ssell="${esc(b.key)}">Продать</button></div>
  <p class="hint" data-sinfo="${esc(b.key)}">Выберите тикер, чтобы увидеть цену и размер лота.</p>`;
}

function bind(sec, ctx) {
  const { rub, num4 } = ctx.fmt;
  const inputs = (key) => {
    const id = String((sec.querySelector(`[data-sid="${key}"]`) || {}).value || '').trim().toUpperCase();
    return { id, lots: parseInt((sec.querySelector(`[data-slots="${key}"]`) || {}).value, 10) };
  };
  const info = (key) => {
    const { id, lots } = inputs(key), p = sec.querySelector(`[data-sinfo="${key}"]`), x = byId.get(id), b = ctx.getState().brokers.find((q) => q.key === key);
    if (!p) return;
    if (!x) { p.textContent = id ? 'Такого тикера нет в списке.' : 'Выберите тикер, чтобы увидеть цену и размер лота.'; return; }
    const f = fee(b, ctx.fees), lotCost = x.price * x.lot;
    p.textContent = `${x.id} ${x.name}: ${num4(x.price)} ₽, лот ${x.lot} шт., один лот ${rub(lotCost)}.` + (lots > 0 ? ` ${lots} лот. = ${rub(lots * lotCost)}, комиссия ${rub(lots * lotCost * f.rate)}.` : '');
  };
  sec.querySelectorAll('[data-sid]').forEach((x) => { x.oninput = () => info(x.dataset.sid); });
  sec.querySelectorAll('[data-slots]').forEach((x) => { x.oninput = () => info(x.dataset.slots); });
  const trade = async (key, side) => {
    if (busy) return;
    busy = true;
    try {
      const { id, lots } = inputs(key);
      if (Date.now() - loadedAt > 120000) await load(ctx, true);
      const x = byId.get(id), b = ctx.getState().brokers.find((q) => q.key === key);
      if (!x) { ctx.apply({ error: id ? 'Тикер ' + id + ' не найден в списке или цены ещё не загружены.' : 'Укажите тикер.' }); return; }
      const f = fee(b, ctx.fees);
      if (lots > 0 && ctx.ask) {
        const qty = lots * x.lot, cost = qty * x.price, fv = cost * f.rate;
        const text = (isLive ? '' : '⚠ Цена не с биржи (сохранённая копия), реальная может отличаться. ') + `${side === 'buy' ? 'Купить' : 'Продать'} ${lots} лот. ${x.id} (${qty} шт.) по ${num4(x.price)} ₽. Сумма ${rub(cost)}, комиссия ${rub(fv)}, ${side === 'buy' ? 'спишется ' + rub(cost + fv) : 'поступит ' + rub(cost - fv)}. Подтвердить сделку?`;
        if (!ctx.ask(text)) { ctx.apply({ error: 'Сделка отменена.' }); return; }
      }
      if (side === 'buy') ctx.apply(buyStock(ctx.getState(), key, { id: x.id, name: x.name, lots, lotSize: x.lot, price: x.price, feeRate: f.rate }), `Куплено ${lots} лот. ${x.id}.`);
      else { const r = sellStock(ctx.getState(), key, { id: x.id, lots, price: x.price, feeRate: f.rate }); ctx.apply(r, r.gain != null ? `Продано ${lots} лот. ${x.id}, результат ${ctx.fmt.sg(r.gain)}. Налог с прибыли брокер удержит при выводе или в конце года.` : ''); }
    } finally { busy = false; }
  };
  sec.querySelectorAll('[data-sbuy]').forEach((x) => { x.onclick = () => trade(x.dataset.sbuy, 'buy'); });
  sec.querySelectorAll('[data-ssell]').forEach((x) => { x.onclick = () => trade(x.dataset.ssell, 'sell'); });
}

register({
  id: 'stocks',
  brokerHtml,
  bind,
  prices,
  valueOf: (state) => stockValue(state, prices()),
  onOpen: load,
  opLabels: { stockbuy: 'Покупка акций', stocksell: 'Продажа акций' },
});
