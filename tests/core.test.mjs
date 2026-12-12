import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, addBroker, topUp, deposit, withdraw } from '../src/engine/ledger.js';
import { buyFx, sellFx, quote, paySelfTax } from '../src/engine/fxops.js';
import { buyStock, sellStock } from '../src/engine/stockops.js';
import { commit, migrate, snapshot, invariants, saveState, loadState, portfolio, KEYS } from '../src/engine/core.js';

const T0 = Date.parse('2026-12-11T12:00:00Z');
let clock = T0;
const step = (s, res, id) => { clock += 10000; const r = commit(s, res, { now: clock, opId: id }); assert.ok(!r.error, r.error); return r; };
const start = () => {
  let s = migrate(newState(T0));
  s = step(s, addBroker(s, { brokerId: 'vtb_base', name: 'ВТБ' }, clock)).state;
  s = step(s, deposit(s, 'b1', 100000, clock)).state;
  return s;
};
const SB = { id: 'SBER', name: 'Сбербанк', lotSize: 10, feeRate: 0.001 };

test('покупка USD за RUB и продажа обратно: остатки до и после, дебет и кредит, комиссии', () => {
  let s = start();
  const b = step(s, buyFx(s, 'b1', { cur: 'USD', qty: 500, price: 80, feeRate: 0.001, ts: clock }), 'buy-usd');
  assert.equal(b.op.bal.before.RUB, 100000); assert.equal(b.op.bal.after.USD, 500); assert.equal(b.op.bal.after.RUB, 100000 - 40040);
  assert.deepEqual(b.op.debit, { RUB: 40040 }); assert.deepEqual(b.op.credit, { USD: 500 });
  assert.equal(b.op.fee, 40); assert.equal(b.op.pair, 'USD/RUB'); assert.equal(b.state.totals.fees, 40);
  s = b.state;
  const sl = step(s, sellFx(s, 'b1', { cur: 'USD', qty: 500, price: 80, feeRate: 0.001, ts: clock }), 'sell-usd');
  assert.equal(sl.op.gain, 39960 - 40040); assert.equal(sl.state.totals.realized, -80); assert.equal(sl.state.totals.fees, 80);
  assert.equal(snapshot(sl.state).USD, undefined);
});

test('повторное проведение той же операции и двойной клик отклоняются', () => {
  let s = start();
  const res = buyFx(s, 'b1', { cur: 'USD', qty: 10, price: 80, ts: clock });
  const a = commit(s, res, { now: clock + 5000, opId: 'x1' }); assert.ok(!a.error);
  const dup = commit(a.state, buyFx(a.state, 'b1', { cur: 'USD', qty: 10, price: 80, ts: clock }), { now: clock + 5200, opId: 'x2' });
  assert.equal(dup.duplicate, true);
  const same = commit(a.state, buyFx(a.state, 'b1', { cur: 'USD', qty: 10, price: 80, ts: clock }), { now: clock + 5000, opId: 'x1' });
  assert.equal(same.duplicate, true);
  const later = commit(a.state, buyFx(a.state, 'b1', { cur: 'USD', qty: 10, price: 80, ts: clock }), { now: clock + 20000, opId: 'x3' });
  assert.ok(!later.error);
});

test('отрицательные балансы невозможны: модуль отклоняет, а ядро ловит ошибочный результат', () => {
  const s = start();
  assert.ok(buyFx(s, 'b1', { cur: 'USD', qty: 5000, price: 80, ts: clock }).error);
  assert.ok(sellFx(s, 'b1', { cur: 'USD', qty: 1, price: 80, ts: clock }).error);
  const broken = JSON.parse(JSON.stringify(s)); broken.brokers[0].cash.RUB = -5; broken.ops.unshift({ ts: clock, type: 'trade', amount: -5 });
  const r = commit(s, { state: broken }, { now: clock + 99999, opId: 'bad' });
  assert.match(r.error, /отрицательный остаток/); assert.deepEqual(invariants(s), []);
});

test('акции за RUB и продажа, итог портфеля без двойного учёта и тождество капитала', () => {
  let s = start();
  s = step(s, buyFx(s, 'b1', { cur: 'USD', qty: 200, price: 80, feeRate: 0.001, ts: clock })).state;
  s = step(s, buyStock(s, 'b1', { ...SB, lots: 20, price: 100, ts: clock })).state;
  const ps = { SBER: 120 };
  let p = portfolio(s, { quotes: { USD: quote(85, 0) }, prices: ps });
  assert.ok(Math.abs(p.drift) < 0.05, 'drift ' + p.drift);
  assert.equal(p.total, Math.round((s.wallet.RUB + s.brokers[0].cash.RUB + 200 * 85 + 200 * 120) * 100) / 100);
  s = step(s, sellStock(s, 'b1', { id: 'SBER', lots: 10, price: 120, feeRate: 0.001, ts: clock })).state;
  s = step(s, withdraw(s, 'b1', 5000, clock)).state;
  p = portfolio(s, { quotes: { USD: quote(85, 0) }, prices: ps });
  assert.ok(Math.abs(p.drift) < 0.05, 'drift ' + p.drift);
  assert.ok(p.taxesPaid > 0); assert.ok(p.fees > 0); assert.equal(p.external, 100000);
  assert.equal(p.net, Math.round((p.total - 100000 - p.taxesOwed) * 100) / 100);
});

test('налог по валюте платится из кошелька и не ломает тождество капитала', () => {
  let s = start();
  s = step(s, buyFx(s, 'b1', { cur: 'USD', qty: 100, price: 80, ts: clock })).state;
  s = step(s, sellFx(s, 'b1', { cur: 'USD', qty: 100, price: 90, ts: clock })).state;
  s = step(s, topUp(s, 5000, clock)).state;
  s = step(s, paySelfTax(s, '2026', clock)).state;
  const p = portfolio(s, { quotes: {}, prices: {} });
  assert.ok(Math.abs(p.drift) < 0.05, 'drift ' + p.drift); assert.ok(p.taxesPaid > 0);
});

test('сохранение и восстановление после перезагрузки, резервная копия при порче', () => {
  const store = (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; })();
  let s = start(); assert.ok(saveState(store, s).ok);
  s = step(s, buyFx(s, 'b1', { cur: 'USD', qty: 50, price: 80, ts: clock })).state; saveState(store, s);
  const l = loadState(store, () => newState(T0)); assert.deepEqual(snapshot(l.state), snapshot(s)); assert.ok(!l.restored);
  store.setItem(KEYS.main, '{оборвано');
  const r = loadState(store, () => newState(T0)); assert.ok(r.restored); assert.ok(snapshot(r.state).RUB > 0);
  store.setItem(KEYS.bak, '[]');
  const f = loadState(store, () => newState(T0)); assert.ok(f.fresh); assert.equal(f.state.wallet.RUB, 100000);
  const neg = JSON.parse(JSON.stringify(s)); neg.wallet.RUB = -1; store.setItem(KEYS.main, JSON.stringify(neg)); store.setItem(KEYS.bak, '');
  assert.ok(loadState(store, () => newState(T0)).fresh);
});

test('миграция версии 1 сохраняет остатки; нет курса: предупреждение вместо подмены', () => {
  let v1 = newState(T0); v1 = addBroker(v1, { brokerId: 'vtb_base', name: 'ВТБ' }, T0).state; v1 = deposit(v1, 'b1', 30000, T0).state;
  const m = migrate(v1); assert.equal(m.v, 2); assert.deepEqual(snapshot(m), snapshot(v1)); assert.ok(m.ops.every((o) => o.id));
  let s = start(); s = step(s, buyFx(s, 'b1', { cur: 'EUR', qty: 10, price: 90, ts: clock })).state;
  const p = portfolio(s, { quotes: {}, prices: {} });
  assert.ok(p.warnings.some((w) => w.includes('EUR'))); assert.equal(p.rows.find((r) => r.ccy === 'EUR').live, false);
});
