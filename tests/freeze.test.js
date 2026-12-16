import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, addBroker } from '../src/engine/ledger.js';
import { addCryptoBroker } from '../src/engine/tradeops.js';
import { freezeFunds, thawFunds, frozenOf, resizeFreeze } from '../src/engine/cabinetlink.js';

function cabinet() {
  let st = newState();
  st = addCryptoBroker(st, { brokerId: 'okx', name: 'OKX' }).state;
  st = addBroker(st, { brokerId: 'sber', name: 'Сбер' }).state;
  st.brokers[0].cash.USD = 1000; st.brokers[1].cash.RUB = 100000;
  const seen = new Set();
  return { read: () => st, run(fn, meta = {}) { if (meta.opId && seen.has(meta.opId)) return { duplicate: true, error: 'дубль' }; const r = fn(st); if (r.error) return r; st = r.state; if (meta.opId) seen.add(meta.opId); return r; } };
}

test('заморозка забирает деньги из доступных, возврат кладёт итог', () => {
  const cab = cabinet();
  assert.ok(freezeFunds(cab, 'crypto', '', 600).ok);
  assert.equal(cab.read().brokers[0].cash.USD, 400);
  assert.equal(frozenOf(cab.read(), 'crypto').margin, 600);
  assert.ok(thawFunds(cab, 'crypto', 660).ok);
  assert.ok(Math.abs(cab.read().brokers[0].cash.USD - 1060) < 1e-6);
  assert.equal(frozenOf(cab.read(), 'crypto'), null);
});
test('не хватает денег для заморозки', () => {
  const cab = cabinet();
  const r = freezeFunds(cab, 'crypto', '', 5000);
  assert.equal(r.ok, false); assert.match(r.text, /Не хватает 4000\.00 USD \(USDT\) на счёте «OKX»/);
  assert.equal(cab.read().brokers[0].cash.USD, 1000);
});
test('Мосбиржа: убыток уменьшает возврат, прибыль идёт в налоговую базу брокера', () => {
  const cab = cabinet();
  assert.ok(freezeFunds(cab, 'moex', 'sber', 50000).ok);
  assert.equal(cab.read().brokers[1].cash.RUB, 50000);
  assert.ok(thawFunds(cab, 'moex', 52000).ok);
  const b = cab.read().brokers[1];
  assert.equal(b.cash.RUB, 102000); assert.equal(b.realizedYtd, 2000);
  assert.ok(freezeFunds(cab, 'moex', 'sber', 10000).ok);
  assert.ok(thawFunds(cab, 'moex', 9000).ok);
  assert.equal(cab.read().brokers[1].cash.RUB, 101000);
});

test('изменение резерва на ходу: больше, меньше, не хватает денег', () => {
  const cab = cabinet();
  assert.ok(freezeFunds(cab, 'crypto', '', 600).ok);
  assert.ok(resizeFreeze(cab, 'crypto', 200).ok);
  assert.equal(cab.read().brokers[0].cash.USD, 200); assert.equal(frozenOf(cab.read(), 'crypto').margin, 800);
  assert.ok(resizeFreeze(cab, 'crypto', -300).ok);
  assert.ok(Math.abs(cab.read().brokers[0].cash.USD - 500) < 1e-6); assert.equal(frozenOf(cab.read(), 'crypto').margin, 500);
  const bad = resizeFreeze(cab, 'crypto', 9999);
  assert.equal(bad.ok, false); assert.match(bad.text, /Не хватает/);
  assert.equal(frozenOf(cab.read(), 'crypto').margin, 500); assert.ok(Math.abs(cab.read().brokers[0].cash.USD - 500) < 1e-6);
  assert.equal(resizeFreeze(cab, 'crypto', -500).ok, false);
  assert.ok(thawFunds(cab, 'crypto', 520).ok);
  assert.ok(Math.abs(cab.read().brokers[0].cash.USD - 1020) < 1e-6);
});
test('изменение резерва Мосбиржи не создаёт налоговую базу', () => {
  const cab = cabinet();
  assert.ok(freezeFunds(cab, 'moex', 'sber', 40000).ok);
  assert.ok(resizeFreeze(cab, 'moex', 10000).ok);
  const b = cab.read().brokers[1];
  assert.equal(b.cash.RUB, 50000); assert.equal(b.realizedYtd, 0); assert.equal(frozenOf(cab.read(), 'moex').margin, 50000);
});
