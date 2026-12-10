import test from 'node:test';
import assert from 'node:assert/strict';
import { resultOf, feeRateOf, sgn } from '../src/journal.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test('лонг в плюс: прибыль, комиссия из плана записи, процент от капитала и от вложенного', () => {
  const r = { dir: 'long', market: 'crypto', price: 100, stop: 95, tp: 110, qty: 2, equity: 1000, ts: '2026-12-01T10:00:00Z', plan: { feesAtStop: 2 * (100 + 95) * 0.001 } };
  near(feeRateOf(r), 0.001);
  const x = resultOf(r, 110, Date.parse('2026-12-02T10:00:00Z'));
  near(x.gross, 20); near(x.fees, 0.42); near(x.net, 19.58);
  near(x.pctEquity, 1.958); near(x.margin, 200); near(x.pctInvested, 9.79);
  assert.equal(x.cur, 'USDT');
});

test('шорт в минус: убыток отрицательный', () => {
  const r = { dir: 'short', market: 'stocks', price: 100, stop: 105, tp: 90, qty: 1, equity: 500, ts: '2026-12-01T10:00:00Z' };
  const x = resultOf(r, 105, Date.parse('2026-12-01T12:00:00Z'));
  near(x.gross, -5); near(x.fees, 0.205); near(x.net, -5.205);
  near(x.pctEquity, -1.041);
  assert.equal(x.cur, '₽');
});

test('нет капитала или объёма: процент не считается, неверные данные дают null', () => {
  assert.equal(resultOf({ dir: 'long', market: 'crypto', price: 100, qty: 1, ts: '2026-12-01T10:00:00Z' }, 101, 0 + Date.parse('2026-12-02T00:00:00Z')).pctEquity, null);
  assert.equal(resultOf({ dir: 'long', market: 'crypto', price: 100, qty: 0 }, 101), null);
  assert.equal(resultOf({ dir: 'long', market: 'crypto', price: 0, qty: 1 }, 101), null);
  assert.equal(resultOf({ dir: 'long', market: 'crypto', price: 100, qty: 1 }, 'abc'), null);
});

test('знак и формат суммы', () => {
  assert.equal(sgn(5.5), '+5,5');
  assert.equal(sgn(-5.5), '−5,5');
  assert.equal(sgn(0), '0');
});
