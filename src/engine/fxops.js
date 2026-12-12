// Покупка и продажа валюты на счёте брокера. Чистые функции над состоянием из ledger.js: каждая возвращает { state } или { error }.
// Покупка идёт по цене продавца (ask), продажа по цене покупателя (bid): разница между ними и комиссия брокера делают сделку реалистичной.
// Налог: по валютным операциям брокер не налоговый агент, налог на курсовую разницу игрок платит сам по декларации 3-НДФЛ (покупка не облагается, облагается прибыль от продажи).
// Операции журнала несут структурные поля (asset, pair, side, qty, price, fee, gain): их читает core.js.
import { taxOnBase, summary } from './ledger.js';

export const CURRENCIES = ['USD', 'EUR', 'CNY'];
const r2 = (x) => Math.round(x * 100) / 100;
const r8 = (x) => Math.round(x * 1e8) / 1e8;
const clone = (s) => JSON.parse(JSON.stringify(s));
const year = (ts) => String(new Date(ts).getUTCFullYear());

export function quote(mid, spread = 0.0002) { return { mid, bid: mid * (1 - spread), ask: mid * (1 + spread) }; }

function prep(state, key) {
  const s = clone(state), br = s.brokers.find((b) => b.key === key);
  if (!br) return { error: 'Брокер не найден.' };
  br.lots = br.lots || {}; s.selfTax = s.selfTax || {};
  return { s, br };
}

export function buyFx(state, key, { cur, qty, price, feeRate = 0, ts = Date.now() }) {
  if (!CURRENCIES.includes(cur)) return { error: 'Эта валюта пока недоступна.' };
  if (!(qty > 0) || !(price > 0)) return { error: 'Укажите количество валюты.' };
  const p = prep(state, key); if (p.error) return p;
  const { s, br } = p, cost = r2(qty * price), fee = r2(cost * feeRate), total = r2(cost + fee);
  if (total > br.cash.RUB + 1e-9) return { error: 'Не хватает рублей на счёте брокера: нужно ' + total.toFixed(2) + ' ₽ с комиссией.' };
  br.cash.RUB = r2(br.cash.RUB - total); br.cash[cur] = r8((br.cash[cur] || 0) + qty);
  (br.lots[cur] = br.lots[cur] || []).push({ qty, unit: total / qty, ts });
  s.ops.unshift({ ts, type: 'fxbuy', cur, amount: -total, broker: br.name, asset: cur, pair: cur + '/RUB', side: 'buy', qty, price, fee, note: `Куплено ${qty} ${cur} по ${price.toFixed(4)} ₽, комиссия ${fee.toFixed(2)} ₽` });
  return { state: s, total, fee };
}

export function sellFx(state, key, { cur, qty, price, feeRate = 0, ts = Date.now() }) {
  if (!CURRENCIES.includes(cur)) return { error: 'Эта валюта пока недоступна.' };
  if (!(qty > 0) || !(price > 0)) return { error: 'Укажите количество валюты.' };
  const p = prep(state, key); if (p.error) return p;
  const { s, br } = p;
  if (qty > (br.cash[cur] || 0) + 1e-9) return { error: 'Столько ' + cur + ' на счёте нет.' };
  const proceeds = r2(qty * price), fee = r2(proceeds * feeRate), net = r2(proceeds - fee);
  let left = qty, basis = 0;
  const lots = br.lots[cur] || [];
  while (left > 1e-9 && lots.length) {
    const lot = lots[0], take = Math.min(lot.qty, left);
    basis += take * lot.unit; lot.qty = r8(lot.qty - take); left = r8(left - take);
    if (lot.qty <= 1e-9) lots.shift();
  }
  basis = r2(basis);
  const gain = r2(net - basis);
  br.cash[cur] = Math.max(0, r8((br.cash[cur] || 0) - qty)); br.cash.RUB = r2(br.cash.RUB + net);
  const y = year(ts), st = (s.selfTax[y] = s.selfTax[y] || { base: 0, paid: 0 });
  st.base = r2(st.base + gain);
  s.ops.unshift({ ts, type: 'fxsell', cur, amount: net, broker: br.name, asset: cur, pair: cur + '/RUB', side: 'sell', qty, price, fee, gain, note: `Продано ${qty} ${cur} по ${price.toFixed(4)} ₽, комиссия ${fee.toFixed(2)} ₽, результат ${gain >= 0 ? '+' : '−'}${Math.abs(gain).toFixed(2)} ₽` });
  return { state: s, gain, net, fee };
}

// Налог по валютным сделкам за год, который игрок платит сам (декларация до 30 апреля, уплата до 15 июля следующего года).
export function selfTaxOwed(state, y) {
  const r = (state.selfTax || {})[y]; if (!r) return 0;
  return Math.max(0, r2(taxOnBase(r.base) - r.paid));
}
export const selfTaxTotal = (state) => r2(Object.keys(state.selfTax || {}).reduce((a, y) => a + selfTaxOwed(state, y), 0));

export function paySelfTax(state, y, ts = Date.now()) {
  const owed = selfTaxOwed(state, y);
  if (owed <= 0) return { error: 'Налога к уплате нет.' };
  if (owed > state.wallet.RUB + 1e-9) return { error: 'В кошельке не хватает ' + (owed - state.wallet.RUB).toFixed(2) + ' ₽.' };
  const s = clone(state); s.wallet.RUB = r2(s.wallet.RUB - owed); s.selfTax[y].paid = r2(s.selfTax[y].paid + owed);
  s.ops.unshift({ ts, type: 'selftax', cur: 'RUB', amount: -owed, note: 'НДФЛ с валютных сделок за ' + y + ' год (уплата самостоятельно)' });
  return { state: s, paid: owed };
}

// Валюта на счетах по цене продажи (bid) и средняя цена покупки.
export function fxHoldings(state, quotes) {
  const out = [];
  for (const b of state.brokers) for (const cur of CURRENCIES) {
    const qty = b.cash[cur] || 0; if (qty <= 1e-9) continue;
    const lots = (b.lots || {})[cur] || [], basis = lots.reduce((a, l) => a + l.qty * l.unit, 0), q = quotes && quotes[cur];
    out.push({ broker: b.name, key: b.key, cur, qty, avg: lots.length ? basis / qty : null, value: q ? r2(qty * q.bid) : null, pnl: q && lots.length ? r2(qty * q.bid - basis) : null });
  }
  return out;
}

export function totals(state, quotes) {
  const s = summary(state), h = fxHoldings(state, quotes), fxValue = r2(h.reduce((a, x) => a + (x.value || 0), 0)), selfOwed = selfTaxTotal(state);
  const capital = r2(s.capital + fxValue);
  return { ...s, fxValue, selfOwed, capital, net: r2(capital - s.owed - selfOwed - s.external) };
}
