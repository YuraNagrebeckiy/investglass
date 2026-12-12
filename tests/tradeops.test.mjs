import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/ledgerstore.js';
import { addBroker, deposit } from '../src/engine/ledger.js';
import { buyFx, quote } from '../src/engine/fxops.js';
import { addCryptoBroker, accountFor, openTrade, closeTrade, tradeHoldings, tradeValue } from '../src/engine/tradeops.js';
import { portfolio, snapshot, invariants } from '../src/engine/core.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const T = Date.parse('2026-12-12T15:00:00Z');
const ok = (r) => { assert.ok(!r.error, r.error); return r; };
const setup = () => {
  const st = createStore({ storage: mem() });
  ok(st.run((s) => addCryptoBroker(s, { brokerId: 'okx', name: 'OKX' }, T), { now: T }));
  ok(st.run((s) => addBroker(s, { brokerId: 'vtb_base', name: 'ВТБ' }, T), { now: T + 1 }));
  ok(st.run((s) => deposit(s, 'b1', 40000, T), { now: T + 2 }));
  ok(st.run((s) => deposit(s, 'b2', 30000, T), { now: T + 3 }));
  ok(st.run((s) => buyFx(s, 'b1', { cur: 'USD', qty: 300, price: 80, feeRate: 0, ts: T }), { now: T + 4 }));
  return st;
};

test('брокер по крипте один, счёт для сделки выбирается по рынку', () => {
  const st = setup(), s = st.read();
  assert.ok(st.run((x) => addCryptoBroker(x, { brokerId: 'binance', name: 'Binance' }, T), { now: T + 9 }).error);
  assert.equal(accountFor(s, { market: 'crypto' }).brokerId, 'okx');
  assert.equal(accountFor(s, { market: 'stocks', broker: 'vtb_base' }).brokerId, 'vtb_base');
});

test('покупка крипты списывает доллары вместе с комиссией, маржа резервируется, итог портфеля меняется только на комиссию', () => {
  const st = setup(), q = { USD: quote(80, 0) };
  const before = portfolio(st.read(), { quotes: q }).total;
  const r = ok(st.run((s) => openTrade(s, 'b1', { id: '100', symbol: 'BTC-USDT', market: 'crypto', dir: 'long', margin: 100, fee: 0.5, qty: 0.001, price: 100000, ts: T }), { now: T + 10 }));
  const s = st.read();
  assert.equal(s.brokers[0].cash.USD, 199.5); assert.equal(snapshot(s)['POS:100'], 100); assert.deepEqual(invariants(s), []);
  const pv = tradeValue(s, { 'BTC-USDT': 100000 }, q);
  const after = portfolio(s, { quotes: q, extra: pv }).total;
  assert.ok(Math.abs(before - after - 0.5 * 80) < 0.02, `${before} ${after}`);
  assert.equal(r.op.fee, 40);
});

test('не хватает денег: понятная ошибка с суммой, состояние не меняется', () => {
  const st = setup(), raw = JSON.stringify(st.read());
  const r = st.run((s) => openTrade(s, 'b1', { id: '101', symbol: 'ETH-USDT', market: 'crypto', margin: 400, fee: 1, qty: 1, price: 3000, ts: T }), { now: T + 10 });
  assert.match(r.error, /Не хватает 101\.00 USD \(USDT\)/); assert.equal(r.short, 101);
  assert.equal(JSON.stringify(st.read()), raw);
});

test('крипта не покупается на счёте Мосбиржи и наоборот; повтор той же сделки отклоняется', () => {
  const st = setup();
  assert.match(st.run((s) => openTrade(s, 'b2', { id: '1', symbol: 'BTC-USDT', market: 'crypto', margin: 10, qty: 1, price: 1, ts: T }), { now: T + 10 }).error, /брокер по крипте/i);
  assert.match(st.run((s) => openTrade(s, 'b1', { id: '2', symbol: 'SBER', market: 'stocks', margin: 10, qty: 1, price: 1, ts: T }), { now: T + 11 }).error, /Мосбиржи/);
  ok(st.run((s) => openTrade(s, 'b2', { id: '3', symbol: 'SBER', market: 'stocks', margin: 1000, fee: 3, qty: 10, price: 100, ts: T }), { now: T + 12 }));
  assert.ok(st.run((s) => openTrade(s, 'b2', { id: '3', symbol: 'SBER', market: 'stocks', margin: 1000, fee: 3, qty: 10, price: 100, ts: T }), { now: T + 5000 }).error);
});

test('закрытие с прибылью возвращает маржу и результат, доллары получают партию по цене входа, прибыль идёт в итог', () => {
  const st = setup();
  ok(st.run((s) => openTrade(s, 'b1', { id: '100', symbol: 'BTC-USDT', market: 'crypto', margin: 100, fee: 0.5, qty: 0.001, price: 100000, ts: T }), { now: T + 10 }));
  const c = ok(st.run((s) => closeTrade(s, 'b1', { id: '100', credit: 100 + 9.5 + 0.5, net: 9.5, exitPrice: 110000, ts: T + 99 }), { now: T + 20 }));
  const s = st.read();
  assert.equal(s.brokers[0].cash.USD, 309.5); assert.equal(s.brokers[0].positions['100'], undefined);
  assert.equal(c.gain, 760); assert.equal(s.totals.realized, 760);
  assert.equal(s.brokers[0].realizedYtd, 0);
  const p = portfolio(s, { quotes: { USD: quote(80, 0) } });
  assert.ok(Math.abs(p.drift) < 0.05, 'drift ' + p.drift);
});

test('убыток больше маржи списывает только маржу; результат по бумаге Мосбиржи идёт в налоговую базу брокера', () => {
  const st = setup();
  ok(st.run((s) => openTrade(s, 'b1', { id: '7', symbol: 'DOGE-USDT', market: 'crypto', margin: 50, fee: 1, qty: 1, price: 1, lev: 10, ts: T }), { now: T + 10 }));
  const c = ok(st.run((s) => closeTrade(s, 'b1', { id: '7', credit: -20, net: -70, exitPrice: 0.5, ts: T }), { now: T + 20 }));
  assert.equal(c.back, 0); assert.equal(st.read().brokers[0].cash.USD, 249);
  ok(st.run((s) => openTrade(s, 'b2', { id: '8', symbol: 'SBER', market: 'stocks', margin: 5000, fee: 15, qty: 20, price: 250, ts: T }), { now: T + 30 }));
  ok(st.run((s) => closeTrade(s, 'b2', { id: '8', credit: 5000 + 485 + 15, net: 485, exitPrice: 275, ts: T }), { now: T + 40 }));
  assert.equal(st.read().brokers[1].realizedYtd, 485); assert.equal(st.read().brokers[1].cash.RUB, 30000 - 5015 + 5500);
});

test('оценка открытых позиций: Short выигрывает от падения, без цены позиция стоит по марже', () => {
  const st = setup();
  ok(st.run((s) => openTrade(s, 'b2', { id: '9', symbol: 'GAZP', market: 'stocks', dir: 'short', margin: 1000, fee: 3, qty: 10, price: 100, ts: T }), { now: T + 10 }));
  const [h] = tradeHoldings(st.read(), { GAZP: 90 }, {});
  assert.equal(h.value, 1100); assert.equal(h.pnl, 97);
  const [n] = tradeHoldings(st.read(), {}, {});
  assert.equal(n.value, 1000); assert.equal(n.pnl, null);
});
