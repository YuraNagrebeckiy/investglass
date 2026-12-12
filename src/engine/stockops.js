// Покупка и продажа акций на счёте брокера. Чистые функции над состоянием из ledger.js: каждая возвращает { state } или { error }.
// Прибыль от продажи (за вычетом комиссий) попадает в налоговую базу года у брокера: налог удерживается при выводе денег или в конце года (см. ledger.js).
// Цена исполнения: последняя цена биржи, без проскальзывания. Размер заявки кратен лоту.
// Операции журнала несут структурные поля (asset, pair, side, qty, price, fee, gain): их читает core.js.
import { settleYear } from './ledger.js';

const r2 = (x) => Math.round(x * 100) / 100;

function prep(state, key, ts) {
  const st = settleYear(state, key, ts); if (st.error) return st;
  const s = st.state, br = s.brokers.find((b) => b.key === key);
  br.stocks = br.stocks || {};
  return { s, br };
}
const okLots = (lots, lotSize, price) => Number.isInteger(lots) && lots > 0 && lotSize > 0 && price > 0;

export function buyStock(state, key, { id, name, lots, lotSize, price, feeRate = 0, ts = Date.now() }) {
  if (!id) return { error: 'Укажите тикер.' };
  if (!okLots(lots, lotSize, price)) return { error: 'Укажите целое число лотов.' };
  const p = prep(state, key, ts); if (p.error) return p;
  const { s, br } = p, qty = lots * lotSize, cost = r2(qty * price), fee = r2(cost * feeRate), total = r2(cost + fee);
  if (total > br.cash.RUB + 1e-9) return { error: 'Не хватает рублей на счёте брокера: нужно ' + total.toFixed(2) + ' ₽ с комиссией.' };
  br.cash.RUB = r2(br.cash.RUB - total);
  const pos = br.stocks[id] || (br.stocks[id] = { name: name || id, lotSize, qty: 0, lots: [] });
  pos.qty += qty; pos.lotSize = lotSize; pos.lots.push({ qty, unit: total / qty, ts });
  s.ops.unshift({ ts, type: 'stockbuy', cur: 'RUB', amount: -total, broker: br.name, asset: id, pair: id + '/RUB', side: 'buy', qty, price, fee, note: `Куплено ${id}: ${lots} лот. (${qty} шт.) по ${price.toFixed(2)} ₽, комиссия ${fee.toFixed(2)} ₽` });
  return { state: s, total, fee };
}

export function sellStock(state, key, { id, lots, price, feeRate = 0, ts = Date.now() }) {
  if (!id) return { error: 'Укажите тикер.' };
  const p = prep(state, key, ts); if (p.error) return p;
  const { s, br } = p, pos = br.stocks[id];
  if (!pos) return { error: 'Этой акции на счёте нет.' };
  if (!okLots(lots, pos.lotSize, price)) return { error: 'Укажите целое число лотов.' };
  const qty = lots * pos.lotSize;
  if (qty > pos.qty) return { error: `На счёте только ${pos.qty / pos.lotSize} лот. ${id}.` };
  const proceeds = r2(qty * price), fee = r2(proceeds * feeRate), net = r2(proceeds - fee);
  let left = qty, basis = 0;
  while (left > 0 && pos.lots.length) {
    const lot = pos.lots[0], take = Math.min(lot.qty, left);
    basis += take * lot.unit; lot.qty -= take; left -= take;
    if (lot.qty <= 0) pos.lots.shift();
  }
  basis = r2(basis);
  const gain = r2(net - basis);
  pos.qty -= qty; if (pos.qty <= 0) delete br.stocks[id];
  br.cash.RUB = r2(br.cash.RUB + net); br.realizedYtd = r2(br.realizedYtd + gain);
  s.ops.unshift({ ts, type: 'stocksell', cur: 'RUB', amount: net, broker: br.name, asset: id, pair: id + '/RUB', side: 'sell', qty, price, fee, gain, note: `Продано ${id}: ${lots} лот. (${qty} шт.) по ${price.toFixed(2)} ₽, комиссия ${fee.toFixed(2)} ₽, результат ${gain >= 0 ? '+' : '−'}${Math.abs(gain).toFixed(2)} ₽` });
  return { state: s, gain, net, fee, basis };
}

// Позиции по акциям: средняя цена покупки (с комиссией), стоимость по последней цене, результат. Без цены стоимость считается по цене покупки.
export function stockHoldings(state, prices) {
  const out = [];
  for (const b of state.brokers) for (const [id, pos] of Object.entries(b.stocks || {})) {
    const basis = pos.lots.reduce((a, l) => a + l.qty * l.unit, 0), px = prices && prices[id] > 0 ? prices[id] : null;
    out.push({ broker: b.name, key: b.key, id, name: pos.name, qty: pos.qty, lotSize: pos.lotSize, avg: basis / pos.qty, price: px, value: r2(pos.qty * (px ?? basis / pos.qty)), pnl: px ? r2(pos.qty * px - basis) : null });
  }
  return out;
}
export const stockValue = (state, prices) => r2(stockHoldings(state, prices).reduce((a, h) => a + h.value, 0));
