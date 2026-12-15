import test from 'node:test';
import assert from 'node:assert/strict';
import { openWithLimits } from '../src/engine/autotrade.js';
import { newAccount } from '../src/engine/simulator.js';

const cs = [{ t: 100, o: 100, h: 101, l: 99, c: 100 }, { t: 200, o: 100, h: 101, l: 99, c: 100 }];
const dec = { market: 'crypto', id: 'BTC-USDT', hz: 'mid', dir: 'long', signalT: 100, feeRate: 0.001, plan: { atr: 1, stopK: 2, tpK: 3, tf: '1h' } };

test('размер ограничивается максимумом, деньги списываются верно', () => {
  const acct = newAccount(10000), r = openWithLimits(acct, [], dec, cs, { maxNotional: 500 });
  assert.ok(r.ok);
  const n = r.position.qty * r.position.entry;
  assert.ok(n <= 500 + 1e-6 && n > 499);
  assert.ok(Math.abs(r.account.cash - (10000 - n - r.position.feeIn)) < 1e-6);
  assert.equal(r.position.limitedByMax, true);
});
test('размер по риску меньше минимума: вход пропускается', () => {
  const r = openWithLimits(newAccount(10000), [], dec, cs, { minNotional: 5000 });
  assert.equal(r.ok, false); assert.equal(r.reason, 'size_below_min');
});
test('свободных денег меньше минимума', () => {
  const r = openWithLimits(newAccount(100), [], dec, cs, { minNotional: 200 });
  assert.equal(r.reason, 'cash_below_min');
});
test('максимум меньше минимума', () => {
  assert.equal(openWithLimits(newAccount(1000), [], dec, cs, { minNotional: 300, maxNotional: 100 }).reason, 'bad_limits');
});
test('без лимитов работает как раньше', () => {
  const a = newAccount(10000), r = openWithLimits(a, [], dec, cs, {}), s = r.position;
  assert.ok(r.ok && s.limitedByMax === false);
});
