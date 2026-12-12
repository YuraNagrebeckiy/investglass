import test from 'node:test';
import assert from 'node:assert/strict';
import { riskNow, checkMove, applyMove, reasonCheck, violationCount, movesSummary, initialLevels } from '../src/engine/moves.js';
import { sealOf, checkSeal } from '../src/engine/lock.js';

const mk = (o = {}) => ({ id: 1, ts: '2026-12-12T10:00:00.000Z', market: 'stocks', symbol: 'SBER', dir: 'long', price: 100, stop: 95, tp: 110, qty: 10, equity: 10000, feeRate: 0.001, plan: { lossNet: 51.95, carry: 0, feesAtStop: 1.95 }, status: 'open', ...o });

test('текущий риск считается по текущему стопу с комиссиями', () => {
  assert.ok(Math.abs(riskNow(mk()).loss - 51.95) < 1e-9);
  assert.ok(riskNow(mk(), 98).loss < riskNow(mk()).loss);
  const be = riskNow(mk(), 100.5);
  assert.equal(be.loss, 0); assert.ok(be.locked > 0);
  assert.ok(Math.abs(riskNow(mk({ dir: 'short', stop: 105, tp: 90 })).loss - (50 + 0.001 * 10 * 205)) < 1e-9);
});

test('стоп в сторону прибыли допустим, против позиции это нарушение плана', () => {
  const up = checkMove(mk(), 'stop', 98);
  assert.equal(up.error, null); assert.equal(up.violation, false); assert.ok(up.dirn > 0);
  const down = checkMove(mk(), 'stop', 93);
  assert.equal(down.error, null); assert.equal(down.violation, true); assert.ok(down.warns.length);
  const sUp = checkMove(mk({ dir: 'short', stop: 105, tp: 90 }), 'stop', 107);
  assert.equal(sUp.violation, true);
  assert.equal(checkMove(mk({ dir: 'short', stop: 105, tp: 90 }), 'stop', 103).violation, false);
});

test('ошибки: сторона от цели и от текущей цены, совпадение, ноль', () => {
  assert.ok(checkMove(mk(), 'stop', 110).error);
  assert.ok(checkMove(mk(), 'stop', 95).error);
  assert.ok(checkMove(mk(), 'stop', 0).error);
  assert.ok(checkMove(mk(), 'stop', 99.5, { last: 99 }).error);
  assert.equal(checkMove(mk(), 'stop', 98, { last: 99 }).error, null);
  assert.ok(checkMove(mk(), 'tp', 94).error);
  assert.equal(checkMove(mk(), 'tp', 115).warns.length > 0, true);
  assert.ok(checkMove(mk(), 'tp', 99, { other: 95 }).warns.some((w) => /не лучше цены входа/.test(w)));
});

test('движение пишет историю, сохраняет начальные уровни и не ломает печать', () => {
  const r = mk(); r.locked = true; r.seal = sealOf(r);
  const a = applyMove(r, 'stop', 98, { reasonId: 'trail', last: 103, now: Date.parse('2026-12-12T12:00:00Z') });
  assert.equal(a.ok, true);
  assert.equal(r.stop, 98); assert.equal(r.stop0, 95); assert.equal(r.tp0, 110);
  assert.equal(checkSeal(r), 'ok');
  assert.ok(r.plan.lossNet < r.plan.lossNet0 && r.plan.lossNet0 === 51.95);
  assert.deepEqual(initialLevels(r), { stop: 95, tp: 110 });
  const b = applyMove(r, 'stop', 96, { reasonId: 'widen', last: 103 });
  assert.equal(b.ok, true); assert.equal(b.entry.violation, true);
  assert.equal(r.stop0, 95); assert.equal(r.moves.length, 2); assert.equal(violationCount(r), 1);
  assert.equal(checkSeal(r), 'ok');
  assert.match(movesSummary(r, 'stop'), /нарушение плана/);
  r.stop0 = 90; assert.equal(checkSeal(r), 'broken');
});

test('без причины движение не записывается, свой текст нужен', () => {
  const r = mk();
  assert.equal(applyMove(r, 'stop', 98, {}).ok, false);
  assert.equal(applyMove(r, 'stop', 98, { reasonId: 'own', reasonOwn: ' ' }).ok, false);
  assert.equal(applyMove(r, 'stop', 98, { reasonId: 'own', reasonOwn: 'по новости' }).ok, true);
  assert.equal(r.stop, 98);
  const bad = mk(); assert.equal(applyMove(bad, 'stop', 110, { reasonId: 'trail' }).ok, false); assert.equal(bad.stop, 95); assert.equal(bad.moves, undefined);
});

test('согласованность причины и движения', () => {
  assert.ok(reasonCheck('stop', 'trail', -1));
  assert.ok(reasonCheck('stop', 'widen', 1));
  assert.equal(reasonCheck('stop', 'trail', 1), '');
  assert.ok(reasonCheck('tp', 'closer', 1));
});
