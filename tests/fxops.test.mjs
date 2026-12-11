import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, addBroker, deposit } from '../src/engine/ledger.js';
import { buyFx, sellFx, quote, selfTaxOwed, paySelfTax, totals, fxHoldings } from '../src/engine/fxops.js';

const T = Date.parse('2026-12-11T12:00:00Z');
const base = () => { let s = newState(T); s = addBroker(s, { brokerId: 'vtb_base', name: 'ВТБ' }, T).state; return deposit(s, 'b1', 100000, T).state; };
test('покупка по ask с комиссией: рубли уменьшаются, валюта и лот появляются', () => {
  const q = quote(80, 0.001), r = buyFx(base(), 'b1', { cur: 'USD', qty: 1000, price: q.ask, feeRate: 0.001, ts: T });
  assert.ok(!r.error); const br = r.state.brokers[0];
  assert.equal(br.cash.USD, 1000); assert.ok(Math.abs(r.fee - 80.08) < 0.01); assert.equal(br.cash.RUB, Math.round((100000 - r.total) * 100) / 100); assert.ok(r.total > 80080);
});
test('не хватает рублей и нет такой валюты', () => {
  assert.ok(buyFx(base(), 'b1', { cur: 'USD', qty: 5000, price: 80, ts: T }).error);
  assert.ok(buyFx(base(), 'b1', { cur: 'XXX', qty: 1, price: 80, ts: T }).error);
  assert.ok(sellFx(base(), 'b1', { cur: 'USD', qty: 1, price: 80, ts: T }).error);
});
test('продажа считает прибыль по FIFO, налог на курсовую разницу платит игрок сам', () => {
  let s = buyFx(base(), 'b1', { cur: 'USD', qty: 500, price: 80, ts: T }).state;
  s = buyFx(s, 'b1', { cur: 'USD', qty: 500, price: 90, ts: T + 1 }).state;
  const r = sellFx(s, 'b1', { cur: 'USD', qty: 600, price: 100, ts: T + 2 });
  assert.equal(r.gain, 600 * 100 - (500 * 80 + 100 * 90)); assert.equal(r.state.brokers[0].cash.USD, 400);
  assert.equal(selfTaxOwed(r.state, '2026'), Math.round(r.gain * 0.13 * 100) / 100);
  assert.equal(r.state.brokers[0].taxWithheldYtd, 0);
});
test('убыток по валюте налога не создаёт; уплата берётся из кошелька', () => {
  let s = buyFx(base(), 'b1', { cur: 'USD', qty: 100, price: 90, ts: T }).state;
  assert.equal(selfTaxOwed(sellFx(s, 'b1', { cur: 'USD', qty: 100, price: 80, ts: T }).state, '2026'), 0);
  s = sellFx(s, 'b1', { cur: 'USD', qty: 100, price: 100, ts: T }).state;
  const owed = selfTaxOwed(s, '2026'); assert.ok(owed > 0);
  assert.equal(paySelfTax({ ...s, wallet: { RUB: 0 } }, '2026', T).error, 'В кошельке не хватает ' + owed.toFixed(2) + ' ₽.');
  const q = paySelfTax({ ...s, wallet: { RUB: 5000 } }, '2026', T); assert.ok(!q.error); assert.equal(selfTaxOwed(q.state, '2026'), 0); assert.equal(q.state.wallet.RUB, 5000 - owed);
});
test('сводка: валюта оценивается по bid, чистая прибыль учитывает налог к уплате самостоятельно', () => {
  const s = buyFx(base(), 'b1', { cur: 'USD', qty: 1000, price: 80, ts: T }).state, qs = { USD: quote(85, 0) };
  const t = totals(s, qs), h = fxHoldings(s, qs);
  assert.equal(h[0].value, 85000); assert.equal(h[0].pnl, 5000); assert.equal(t.capital, 105000); assert.equal(t.net, 5000);
});
