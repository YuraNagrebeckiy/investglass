import assert from 'node:assert/strict';
import test from 'node:test';
import { closeOne } from '../src/engine/closeone.js';

const pos = (o = {}) => ({ id: 'crypto:ZEC-USDT:short:long:1', symbol: 'ZEC-USDT', status: 'open', dir: 'long', entry: 100, qty: 2, feeIn: 0.2, feeRate: 0.001, margin: 40, riskAmount: 10, assumptions: { slip: 0.0005 }, ...o });
const fake = (ps) => { const w = { committed: null }; return { w, getAccount: async () => ({ cash: 1000, budget: 1000 }), listPositions: async () => ps, commitClose: async (x) => { w.committed = x; } }; };

test('закрытие по текущей цене: причина, выход с проскальзыванием, итог после комиссий', async () => {
  const s = fake([pos()]), r = await closeOne(s, pos().id, async () => 110, 1798000000000);
  assert.equal(r.ok, true); assert.equal(r.position.status, 'closed'); assert.equal(r.position.exitReason, 'manual_close'); assert.equal(r.position.exitT, 1798000000);
  const exit = 110 * (1 - 0.0005), net = 1 * 0 + (exit - 100) * 2 - 0.2 - 2 * exit * 0.001;
  assert.ok(Math.abs(r.position.exit - exit) < 1e-9); assert.ok(Math.abs(r.position.net - net) < 1e-9); assert.equal(s.w.committed.position, r.position);
});
test('short и убыток больше залога: итог не ниже потери всей маржи и комиссии входа', async () => {
  const s = fake([pos({ dir: 'short' })]), r = await closeOne(s, pos().id, async () => 200);
  assert.equal(r.ok, true); assert.ok(Math.abs(r.position.net - -(40 + 0.2)) < 1e-9);
});
test('уже закрыта, нет цены, нет счёта: отказ без записи', async () => {
  const a = fake([pos({ status: 'closed' })]); assert.equal((await closeOne(a, pos().id, async () => 110)).ok, false);
  const b = fake([pos()]); assert.equal((await closeOne(b, pos().id, async () => NaN)).ok, false); assert.equal(b.w.committed, null);
  const c = fake([pos()]); c.getAccount = async () => null; assert.equal((await closeOne(c, pos().id, async () => 110)).ok, false);
  const d = fake([pos()]); assert.equal((await closeOne(d, pos().id, async () => { throw new Error('сеть'); })).ok, false);
});
