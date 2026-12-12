// Сделки из журнала на счёте брокера: покупка резервирует маржу и комиссию, закрытие возвращает маржу с результатом.
// Чистые функции над состоянием из ledger.js: каждая возвращает { state } или { error }.
// Крипта идёт на счёте брокера по крипте в долларах (USDT приравнен к USD), всё с Мосбиржи на счёте брокера в рублях.
// Налог: результат сделок с бумагами Мосбиржи попадает в налоговую базу брокера (налоговый агент), по крипте налог в модели не удерживается.
import { settleYear } from './ledger.js';

const r2 = (x) => Math.round(x * 100) / 100;
const r8 = (x) => Math.round(x * 1e8) / 1e8;
const clone = (s) => JSON.parse(JSON.stringify(s));
export const cashCur = (market) => (market === 'crypto' ? 'USD' : 'RUB');
const curName = (c) => (c === 'USD' ? 'USD (USDT)' : '₽');

export function addCryptoBroker(state, { brokerId, name }, ts = Date.now()) {
  if (!brokerId) return { error: 'Выберите биржу.' };
  if (state.brokers.some((b) => b.kind === 'crypto')) return { error: 'Брокер по крипте уже добавлен: он один.' };
  if (state.brokers.some((b) => b.brokerId === brokerId)) return { error: 'Этот брокер уже добавлен.' };
  const s = clone(state), key = 'b' + (s.brokers.reduce((m, b) => Math.max(m, +b.key.slice(1)), 0) + 1);
  s.brokers.push({ key, brokerId, name: name || brokerId, kind: 'crypto', cash: { RUB: 0 }, deposited: 0, withdrawn: 0, realizedYtd: 0, taxWithheldYtd: 0, taxPaidTotal: 0, year: new Date(ts).getUTCFullYear() });
  return { state: s };
}

// Счёт для сделки: крипта идёт на счёт брокера по крипте, остальное на счёт брокера Мосбиржи (выбранного или первого).
export function accountFor(state, { market, broker } = {}) {
  if (market === 'crypto') return state.brokers.find((b) => b.kind === 'crypto') || null;
  const stock = state.brokers.filter((b) => b.kind !== 'crypto');
  return stock.find((b) => b.brokerId === broker) || stock[0] || null;
}

function takeLots(br, cur, qty) {
  const lots = (br.lots && br.lots[cur]) || [];
  let left = qty, basis = 0, lastUnit = lots.length ? lots[lots.length - 1].unit : 0;
  while (left > 1e-9 && lots.length) {
    const lot = lots[0], take = Math.min(lot.qty, left);
    basis += take * lot.unit; lastUnit = lot.unit; lot.qty = r8(lot.qty - take); left = r8(left - take);
    if (lot.qty <= 1e-9) lots.shift();
  }
  return basis + left * lastUnit;
}

export function openTrade(state, key, { id, symbol, market, dir = 'long', margin, fee = 0, qty, price, lev = 1, ts = Date.now() }) {
  if (!id || !symbol) return { error: 'Нет данных сделки.' };
  if (!(margin > 0) || !(qty > 0) || !(price > 0) || !(fee >= 0)) return { error: 'Некорректные параметры сделки.' };
  const st = settleYear(state, key, ts); if (st.error) return st;
  const s = st.state, br = s.brokers.find((b) => b.key === key), cur = cashCur(market);
  if ((market === 'crypto') !== (br.kind === 'crypto')) return { error: market === 'crypto' ? 'Для крипты нужен брокер по крипте.' : 'Для бумаг Мосбиржи нужен брокер Мосбиржи, а не брокер по крипте.' };
  br.positions = br.positions || {};
  if (br.positions[id]) return { error: 'Эта сделка уже проведена.', duplicate: true };
  const need = cur === 'RUB' ? r2(margin + fee) : r8(margin + fee), have = br.cash[cur] || 0;
  if (need > have + 1e-9) return { error: `Не хватает ${(need - have).toFixed(2)} ${curName(cur)} на счёте «${br.name}»: нужно ${need.toFixed(2)}, есть ${have.toFixed(2)}.`, short: r2(need - have), need, have, cur };
  const basis = cur === 'RUB' ? need : takeLots(br, cur, need), unit = cur === 'RUB' ? 1 : basis / need;
  br.cash[cur] = cur === 'RUB' ? r2(have - need) : r8(have - need);
  br.positions[id] = { symbol, market, dir, cur, margin: r8(margin), fee: r8(fee), qty, price, lev, ts, unit };
  const pair = symbol + '/' + (cur === 'RUB' ? 'RUB' : 'USDT');
  s.ops.unshift({ ts, type: 'tradeopen', cur, amount: cur === 'RUB' ? -need : -r8(need), broker: br.name, asset: symbol, pair, side: dir === 'short' ? 'sell' : 'buy', qty, price, fee: r2(fee * unit),
    note: `Покупка ${symbol} (${dir === 'short' ? 'Short' : 'Long'}): ${qty} по ${price}, маржа ${margin.toFixed(2)} ${curName(cur)}, комиссия ${fee.toFixed(2)} ${curName(cur)}` });
  return { state: s, need, cur };
}

// credit: сколько вернуть на счёт (маржа плюс результат минус комиссия выхода и проценты), net: итог сделки после всех затрат в валюте счёта.
export function closeTrade(state, key, { id, credit, net, exitPrice, ts = Date.now() }) {
  const st = settleYear(state, key, ts); if (st.error) return st;
  const s = st.state, br = s.brokers.find((b) => b.key === key), pos = br && br.positions && br.positions[id];
  if (!pos) return { error: 'Открытая позиция не найдена.', missing: true };
  if (!Number.isFinite(credit) || !Number.isFinite(net)) return { error: 'Некорректный результат сделки.' };
  const cur = pos.cur, back = Math.max(0, credit), lossCap = credit < 0;
  if (cur === 'RUB') br.cash.RUB = r2(br.cash.RUB + back);
  else { br.cash[cur] = r8((br.cash[cur] || 0) + back); br.lots = br.lots || {}; if (back > 0) (br.lots[cur] = br.lots[cur] || []).push({ qty: back, unit: pos.unit, ts }); }
  const gain = r2(net * pos.unit);
  if (pos.market !== 'crypto') br.realizedYtd = r2(br.realizedYtd + gain);
  delete br.positions[id];
  s.ops.unshift({ ts, type: 'tradeclose', cur, amount: cur === 'RUB' ? r2(back) : r8(back), broker: br.name, asset: pos.symbol, pair: pos.symbol + '/' + (cur === 'RUB' ? 'RUB' : 'USDT'), side: pos.dir === 'short' ? 'buy' : 'sell', qty: pos.qty, price: exitPrice, gain,
    note: `Закрытие ${pos.symbol}: выход ${exitPrice}, результат ${net >= 0 ? '+' : '−'}${Math.abs(net).toFixed(2)} ${curName(cur)}${lossCap ? ' (убыток больше маржи, потеряна вся маржа)' : ''}` });
  return { state: s, gain, net, back, cur };
}

// Открытые позиции: стоимость = маржа плюс результат по текущей цене (без комиссии выхода), в рублях. Без цены позиция стоит по марже.
export function tradeHoldings(state, prices = {}, quotes = {}) {
  const out = [];
  for (const b of state.brokers) for (const [id, p] of Object.entries(b.positions || {})) {
    const px = prices[p.symbol] > 0 ? prices[p.symbol] : null, d = p.dir === 'short' ? -1 : 1;
    const gross = px ? d * (px - p.price) * p.qty : 0, value = Math.max(0, p.margin + gross);
    const rate = p.cur === 'RUB' ? 1 : (quotes[p.cur] && quotes[p.cur].bid > 0 ? quotes[p.cur].bid : p.unit);
    const cost = (p.margin + p.fee) * p.unit;
    out.push({ id, key: b.key, broker: b.name, symbol: p.symbol, market: p.market, dir: p.dir, cur: p.cur, margin: p.margin, entry: p.price, price: px, qty: p.qty, ts: p.ts,
      value: r2(value * rate), pnl: px ? r2(value * rate - cost) : null, pnlCur: px ? r8(gross - p.fee) : null });
  }
  return out;
}
export const tradeValue = (state, prices, quotes) => r2(tradeHoldings(state, prices, quotes).reduce((a, h) => a + h.value, 0));
