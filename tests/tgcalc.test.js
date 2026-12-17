import test from 'node:test';
import assert from 'node:assert/strict';
import { feeFor, midAmount, position, timeRange } from '../src/engine/tgcalc.js';
const fees = { brokers: [{ id: 'tbank_investor', brokerRate: 0.003, exchangeStock: 0 }, { id: 'vtb_base', brokerRate: 0.0025, exchangeStock: 0.0003, verify: true }], crypto: { okx: { spot: { taker: 0.001, verify: false } } } };
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
test('комиссия: ВТБ Базовый 0,28% для акций, OKX 0,1% для крипты, не первый брокер списка', () => {
  near(feeFor('stock', fees).rate, 0.0028, 1e-12); assert.match(feeFor('stock', fees).label, /ВТБ/); assert.equal(feeFor('stock', fees).verify, true);
  assert.equal(feeFor('crypto', fees).rate, 0.001); assert.ok(feeFor('stock', {}).rate > 0);
});
test('сумма: середина 10 000–50 000 = 30 000', () => {
  assert.equal(midAmount({ min: 10000, max: 50000, budget: 100000 }).amount, 30000);
  assert.equal(midAmount({ min: 0, max: 0, budget: 0 }), null);
  assert.equal(midAmount({ min: 0, max: 20000 }).amount, 20000);
});
test('SHORT PHOR: 6 шт, прибыль и убыток с комиссиями', () => {
  const p = position({ dir: 'short', entry: 4829, stop: 5065, tp: 4356, amount: 30000, rate: 0.0028 });
  assert.equal(p.qty, 6); near(p.notional, 28974); near(p.win.gross, 2838); near(p.win.fee, 81.13 + 73.18, 0.02); near(p.win.net, 2683.69, 0.05);
  near(p.loss.gross, -1416); near(p.loss.net, -1582.22, 0.05); near(p.win.pct, 9.26, 0.01); near(p.loss.pct, -5.46, 0.01); near(p.rr, 1.696, 0.01);
});
test('LONG: прибыль при росте, лоты и нехватка суммы, дробное количество для крипты', () => {
  const p = position({ dir: 'long', entry: 100, stop: 95, tp: 110, amount: 1050, rate: 0, lot: 10 });
  assert.equal(p.qty, 10); assert.equal(p.win.net, 100); assert.equal(p.loss.net, -50); assert.equal(p.rr, 2);
  const no = position({ dir: 'long', entry: 4000, stop: 3900, tp: 4200, amount: 30000, rate: 0.0028, lot: 10 });
  assert.equal(no.fits, false); assert.match(no.why, /лот 10/);
  const c = position({ dir: 'long', entry: 60000, stop: 58000, tp: 64000, amount: 30, rate: 0.001, frac: true });
  assert.ok(c.fits && c.qty > 0 && c.qty < 0.001);
  assert.equal(position({ dir: 'x', entry: 1, stop: 1, tp: 1, amount: 1, rate: 0 }).fits, false);
});
test('время: диапазон по ATR, единицы по таймфрейму, без данных — null', () => {
  const t = timeRange({ entry: 4829, tp: 4356, atr: 118, tf: '1d' });
  assert.deepEqual(t.bars, [5, 17]); assert.equal(t.unit, 'торг. дн.'); assert.match(t.text, /не прогноз/);
  assert.equal(timeRange({ entry: 1, tp: 2, atr: 1, tf: '4h' }).unit, 'ч'); assert.equal(timeRange({ entry: 1, tp: 2, atr: 0, tf: '1d' }), null); assert.equal(timeRange({ entry: 1, tp: 2, atr: 1, tf: '2d' }), null);
});
