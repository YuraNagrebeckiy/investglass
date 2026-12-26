import assert from 'node:assert/strict';
import test from 'node:test';
import { adoptCabinetCloses } from '../src/engine/adopt.js';

const pos = (o = {}) => ({ id: 'crypto:ENA-USDT:short:1', status: 'open', mirrored: true, riskAmount: 10, ...o });
const fake = (ps) => { const w = { closed: [] }; return { w, getAccount: async () => ({ cash: 100 }), listPositions: async () => ps, commitClose: async (x) => { w.closed.push(x.position); } }; };
const cab = (o = {}) => ({ brokers: [{ positions: {} }], ops: [{ type: 'tradeclose', autoClose: { id: 'crypto:ENA-USDT:short:1', exit: 0.12, exitT: 1798000000, net: -4, gross: -3.5, feeOut: 0.1, reason: 'manual_close' } }], ...o });

test('позиция закрыта в кабинете: база закрывает её теми же данными', async () => {
  const s = fake([pos()]), done = await adoptCabinetCloses(s, cab());
  assert.deepEqual(done, ['crypto:ENA-USDT:short:1']);
  const p = s.w.closed[0];
  assert.equal(p.status, 'closed'); assert.equal(p.exit, 0.12); assert.equal(p.net, -4); assert.equal(p.exitReason, 'manual_close'); assert.equal(p.mirrorClosed, true); assert.equal(p.pnlR, -0.4);
});
test('позиция ещё в кабинете, не проводилась, уже закрыта или нет операции: ничего не делается', async () => {
  const inCab = cab({ brokers: [{ positions: { 'auto:crypto:ENA-USDT:short:1': {} } }] });
  for (const [s, c] of [[fake([pos()]), inCab], [fake([pos({ mirrored: false })]), cab()], [fake([pos({ status: 'closed' })]), cab()], [fake([pos()]), cab({ ops: [] })]]) {
    assert.deepEqual(await adoptCabinetCloses(s, c), []); assert.equal(s.w.closed.length, 0);
  }
});
