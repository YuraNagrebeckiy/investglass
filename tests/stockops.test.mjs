import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, addBroker, deposit, withdraw, taxOwed } from '../src/engine/ledger.js';
import { buyStock, sellStock, stockHoldings, stockValue } from '../src/engine/stockops.js';

const T = Date.parse('2026-12-11T12:00:00Z');
const base = () => { let s = newState(T); s = addBroker(s, { brokerId: 'vtb_base', name: 'ВТБ' }, T).state; return deposit(s, 'b1', 100000, T).state; };
const A = { id: 'SBER', name: 'Сбербанк', lotSize: 10, feeRate: 0.001, ts: T };
test('покупка кратна лоту, комиссия входит в среднюю цену', () => {
  const r = buyStock(base(), 'b1', { ...A, lots: 10, price: 100 });
  assert.ok(!r.error); assert.equal(r.fee, 10); assert.equal(r.total, 10010);
  const h = stockHoldings(r.state, { SBER: 100 })[0]; assert.equal(h.qty, 100); assert.equal(Math.round(h.avg * 1000) / 1000, 100.1); assert.equal(h.pnl, -10);
  assert.ok(buyStock(base(), 'b1', { ...A, lots: 1.5, price: 100 }).error);
  assert.ok(buyStock(base(), 'b1', { ...A, lots: 1000, price: 100 }).error);
});
test('продажа с прибылью: результат идёт в налоговую базу, налог удерживается при выводе', () => {
  let s = buyStock(base(), 'b1', { ...A, lots: 100, price: 50 }).state;
  const r = sellStock(s, 'b1', { id: 'SBER', lots: 100, price: 60, feeRate: 0.001, ts: T + 1 });
  assert.equal(r.gain, 9890); assert.equal(r.state.brokers[0].realizedYtd, r.gain);
  assert.equal(r.state.brokers[0].stocks.SBER, undefined);
  const owed = taxOwed(r.state.brokers[0]); assert.equal(owed, Math.round(r.gain * 0.13 * 100) / 100);
  const w = withdraw(r.state, 'b1', 50000, T + 2); assert.ok(w.tax > 0);
});
test('продажа с убытком налога не создаёт; нельзя продать больше, чем есть', () => {
  const s = buyStock(base(), 'b1', { ...A, lots: 10, price: 100 }).state;
  const r = sellStock(s, 'b1', { id: 'SBER', lots: 10, price: 90, feeRate: 0.001, ts: T + 1 });
  assert.ok(r.gain < 0); assert.equal(taxOwed(r.state.brokers[0]), 0);
  assert.ok(sellStock(s, 'b1', { id: 'SBER', lots: 11, price: 90, ts: T }).error);
  assert.ok(sellStock(s, 'b1', { id: 'GAZP', lots: 1, price: 90, ts: T }).error);
});
test('частичная продажа списывает лоты по FIFO, оценка идёт по последней цене', () => {
  let s = buyStock(base(), 'b1', { ...A, feeRate: 0, lots: 10, price: 100 }).state;
  s = buyStock(s, 'b1', { ...A, feeRate: 0, lots: 10, price: 200, ts: T + 1 }).state;
  const r = sellStock(s, 'b1', { id: 'SBER', lots: 15, price: 300, feeRate: 0, ts: T + 2 });
  assert.equal(r.basis, 100 * 100 + 50 * 200); assert.equal(r.gain, 15 * 10 * 300 - 20000);
  assert.equal(r.state.brokers[0].stocks.SBER.qty, 50); assert.equal(stockValue(r.state, { SBER: 300 }), 15000);
  assert.equal(stockValue(r.state, {}), 50 * 200);
});
test('исходное состояние не меняется', () => { const s = base(), j = JSON.stringify(s); buyStock(s, 'b1', { ...A, lots: 1, price: 10 }); assert.equal(JSON.stringify(s), j); });
