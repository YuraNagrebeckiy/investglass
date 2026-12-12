import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/ledgerstore.js';
import { addBroker, deposit } from '../src/engine/ledger.js';
import { buyFx } from '../src/engine/fxops.js';
import { addCryptoBroker } from '../src/engine/tradeops.js';
import { reconcile, LEDGER_FROM } from '../src/engine/jledger.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const T = LEDGER_FROM + 3600e3;
const ok = (r) => { assert.ok(!r.error, r.error); return r; };
const setup = () => {
  const st = createStore({ storage: mem() });
  ok(st.run((s) => addCryptoBroker(s, { brokerId: 'okx', name: 'OKX' }, T), { now: T }));
  ok(st.run((s) => addBroker(s, { brokerId: 'vtb_base', name: 'ВТБ' }, T), { now: T + 1 }));
  ok(st.run((s) => deposit(s, 'b1', 40000, T), { now: T + 2 }));
  ok(st.run((s) => deposit(s, 'b2', 30000, T), { now: T + 3 }));
  ok(st.run((s) => buyFx(s, 'b1', { cur: 'USD', qty: 300, price: 80, ts: T }), { now: T + 4 }));
  let recs = [];
  const run = () => reconcile({ store: st, read: () => recs, write: (a) => { recs = a; }, resultOf: (r) => ({ net: (r.exit - r.price) * r.qty - 0.2 }), feeRateOf: () => 0.001, now: () => T + 1000 });
  return { st, run, get recs() { return recs; }, set recs(v) { recs = v; } };
};
const rec = (o) => ({ id: T + 100, ts: new Date(T + 100).toISOString(), status: 'open', market: 'crypto', symbol: 'BTC-USDT', dir: 'long', price: 100, qty: 1, lev: 1, plan: { margin: 100 }, ...o });

test('покупка из журнала проводится один раз, закрытие возвращает деньги с результатом, повтор ничего не меняет', () => {
  const x = setup(); x.recs = [rec({})];
  assert.deepEqual(x.run().opened, [T + 100]);
  assert.ok(Math.abs(x.st.read().brokers[0].cash.USD - 199.9) < 1e-9);
  assert.deepEqual(x.run().opened, []);
  x.recs[0].status = 'closed'; x.recs[0].exit = 110; x.recs[0].exitTs = new Date(T + 500).toISOString();
  assert.deepEqual(x.run().closed, [T + 100]);
  const s = x.st.read();
  assert.ok(Math.abs(s.brokers[0].cash.USD - 309.8) < 1e-6, String(s.brokers[0].cash.USD));
  assert.deepEqual(x.run().closed, []);
  assert.equal(x.recs[0].ledger.closed, true);
});

test('не хватает денег: запись убирается из журнала, причина в rejected, деньги не меняются', () => {
  const x = setup(); x.recs = [rec({ plan: { margin: 900 }, price: 900 })];
  const r = x.run();
  assert.equal(r.rejected.length, 1); assert.match(r.rejected[0].text, /Не хватает/);
  assert.equal(x.recs.length, 0); assert.equal(x.st.read().brokers[0].cash.USD, 300);
});

test('записи до подключения счёта и без брокера не ломают работу; акция списывает рубли у брокера Мосбиржи', () => {
  const x = setup(); x.recs = [rec({ id: 5, ts: '2025-01-01T00:00:00Z' }), rec({ id: T + 200, market: 'stocks', symbol: 'SBER', price: 250, qty: 10, plan: { margin: 2500 }, broker: 'vtb_base' })];
  const r = x.run();
  assert.deepEqual(r.opened, [T + 200]); assert.equal(x.recs.length, 2); assert.equal(x.recs[0].ledger, undefined);
  assert.ok(Math.abs(x.st.read().brokers[1].cash.RUB - (30000 - 2500 - 2.5)) < 0.01);
});
