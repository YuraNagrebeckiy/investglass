import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/ledgerstore.js';
import { addBroker, deposit, topUp } from '../src/engine/ledger.js';
import { buyFx, sellFx } from '../src/engine/fxops.js';
import { snapshot, KEYS } from '../src/engine/core.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const T = Date.parse('2026-12-12T12:00:00Z');
const setup = () => {
  const storage = mem(), events = [];
  const st = createStore({ storage, emit: () => events.push(1) });
  assert.ok(!st.run((s) => addBroker(s, { brokerId: 'vtb_base', name: 'ВТБ' }, T), { now: T }).error);
  assert.ok(!st.run((s) => deposit(s, 'b1', 50000, T), { now: T + 5000 }).error);
  return { storage, events, st };
};

test('операции сохраняются, раздел видит остатки другого раздела, событие отправляется', () => {
  const { storage, events, st } = setup();
  const other = createStore({ storage });
  const r = st.run((s) => buyFx(s, 'b1', { cur: 'USD', qty: 100, price: 80, feeRate: 0.001, ts: T }), { now: T + 20000, extra: { src: 'USDRUBF', live: true } });
  assert.ok(!r.error, r.error); assert.equal(r.op.src, 'USDRUBF');
  assert.equal(snapshot(other.read()).USD, 100);
  assert.ok(events.length >= 3);
});

test('второй раздел не затирает операции первого: чтение всегда свежее', () => {
  const { storage, st } = setup();
  const other = createStore({ storage });
  assert.ok(!st.run((s) => buyFx(s, 'b1', { cur: 'USD', qty: 10, price: 80, ts: T }), { now: T + 20000 }).error);
  assert.ok(!other.run((s) => buyFx(s, 'b1', { cur: 'EUR', qty: 10, price: 90, ts: T }), { now: T + 40000 }).error);
  const snap = snapshot(st.read());
  assert.equal(snap.USD, 10); assert.equal(snap.EUR, 10);
});

test('нехватка денег и повтор не меняют хранилище', () => {
  const { storage, st } = setup();
  const before = storage.getItem(KEYS.main);
  assert.ok(st.run((s) => buyFx(s, 'b1', { cur: 'USD', qty: 5000, price: 80, ts: T }), { now: T + 20000 }).error);
  assert.equal(storage.getItem(KEYS.main), before);
  assert.ok(st.run((s) => sellFx(s, 'b1', { cur: 'USD', qty: 1, price: 80, ts: T }), { now: T + 30000 }).error);
  assert.equal(storage.getItem(KEYS.main), before);
});

test('сброс возвращает 100 000 ₽ и стирает указанные ключи, например журнал', () => {
  const { storage, st } = setup();
  storage.setItem('ig_journal', '[{"id":1}]');
  assert.ok(!st.run((s) => topUp(s, 7000, T), { now: T + 60000 }).error);
  st.reset(['ig_journal']);
  const s = st.read();
  assert.equal(s.wallet.RUB, 100000); assert.equal(s.brokers.length, 0); assert.equal(s.external, 100000);
  assert.equal(storage.getItem('ig_journal'), null);
});
