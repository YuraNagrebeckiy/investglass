import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, addBroker, topUp, deposit, withdraw, recordRealized, taxOnBase, taxOwed, maxWithdraw, summary, settleYear, START_RUB } from '../src/engine/ledger.js';

const T = Date.parse('2026-12-11T12:00:00Z');
const setup = () => { let s = newState(T); s = addBroker(s, { brokerId: 'vtb_base', name: 'ВТБ' }, T).state; return s; };
test('старт 100 000 ₽ в кошельке, пополнение растит вложенное извне', () => {
  let s = newState(T); assert.equal(s.wallet.RUB, START_RUB); s = topUp(s, 50000, T).state; assert.equal(s.wallet.RUB, 150000); assert.equal(s.external, 150000);
  assert.ok(topUp(s, 0).error);
});
test('завод на брокера: нужен брокер и достаточно денег', () => {
  let s = newState(T); assert.ok(deposit(s, 'b1', 1000).error);
  s = setup(); assert.ok(deposit(s, 'b1', 200000).error);
  s = deposit(s, 'b1', 60000, T).state; assert.equal(s.wallet.RUB, 40000); assert.equal(s.brokers[0].cash.RUB, 60000);
  assert.equal(addBroker(s, { brokerId: 'vtb_base' }).error, 'Этот брокер уже добавлен.');
});
test('налог: 13 % до 2,4 млн и 15 % сверху, убыток даёт ноль', () => {
  assert.equal(taxOnBase(100000), 13000); assert.equal(taxOnBase(2400000), 312000); assert.equal(taxOnBase(3400000), 312000 + 150000); assert.equal(taxOnBase(-5000), 0);
});
test('вывод без прибыли идёт без налога; с прибылью удерживается доля налога', () => {
  let s = deposit(setup(), 'b1', 100000, T).state;
  let r = withdraw(s, 'b1', 30000, T); assert.equal(r.tax, 0); assert.equal(r.state.wallet.RUB, 30000);
  s = recordRealized(s, 'b1', 20000, 'тест', T).state; assert.equal(s.brokers[0].cash.RUB, 120000);
  assert.equal(taxOwed(s.brokers[0]), 2600);
  r = withdraw(s, 'b1', 60000, T); assert.equal(r.tax, 1300); assert.equal(r.state.brokers[0].cash.RUB, 120000 - 60000 - 1300); assert.equal(r.state.wallet.RUB, 60000);
  assert.equal(taxOwed(r.state.brokers[0]), 1300);
  const b2 = r.state.brokers[0], rest = withdraw(r.state, 'b1', maxWithdraw(b2), T); assert.ok(!rest.error); assert.ok(rest.state.brokers[0].cash.RUB < 0.05); assert.ok(taxOwed(rest.state.brokers[0]) < 0.05);
});
test('нельзя вывести больше остатка с учётом налога, максимум считается верно', () => {
  let s = deposit(setup(), 'b1', 100000, T).state; s = recordRealized(s, 'b1', 50000, 'x', T).state;
  const br = s.brokers[0], m = maxWithdraw(br); assert.ok(m < br.cash.RUB);
  assert.ok(withdraw(s, 'b1', br.cash.RUB, T).error);
  const ok = withdraw(s, 'b1', m, T); assert.ok(!ok.error); assert.ok(ok.state.brokers[0].cash.RUB < 0.05);
});
test('новый год: налог по итогам года списывается с остатка, счётчики обнуляются', () => {
  let s = deposit(setup(), 'b1', 100000, T).state; s = recordRealized(s, 'b1', 10000, 'x', T).state;
  const n = settleYear(s, 'b1', Date.parse('2027-01-05T00:00:00Z')).state, br = n.brokers[0];
  assert.equal(br.cash.RUB, 110000 - 1300); assert.equal(br.realizedYtd, 0); assert.equal(br.year, 2027); assert.equal(br.taxPaidTotal, 1300);
});
test('сводка: чистая прибыль учитывает ещё не удержанный налог', () => {
  let s = deposit(setup(), 'b1', 100000, T).state; s = recordRealized(s, 'b1', 10000, 'x', T).state;
  const m = summary(s); assert.equal(m.capital, 110000); assert.equal(m.owed, 1300); assert.equal(m.net, 110000 - 1300 - 100000);
});
test('исходное состояние не меняется', () => { const s = setup(), j = JSON.stringify(s); deposit(s, 'b1', 10, T); topUp(s, 5, T); assert.equal(JSON.stringify(s), j); });
