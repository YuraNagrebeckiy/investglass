import test from 'node:test';
import assert from 'node:assert/strict';
import { compareReport } from '../src/engine/levelsreport.js';

const t = (pnlR, o = {}) => ({ status: 'closed', dir: 'long', pnlR, ...o });
const lv = (edited, pct = 0) => ({ levels: { edited, stopDiff: { pct, atr: 0 }, tpDiff: { pct: 0, atr: 0 } } });
const snap = (macd, changed = []) => ({ exitSnapshot: { lights: { macd, ema: 'green', rsi: 'yellow' }, changed } });

test('сделки с правкой уровней и без неё считаются отдельно', () => {
  const r = compareReport([t(2, lv(false)), t(-1, lv(false)), t(3, lv(true, -1)), t(-1, lv(true, 1)), t(1), { status: 'open', pnlR: 5, ...lv(true) }]);
  assert.equal(r.total, 5); assert.equal(r.withLevels, 4);
  assert.equal(r.kept.n, 2); assert.equal(r.kept.avgR, 0.5); assert.equal(r.kept.winRate, 0.5);
  assert.equal(r.edited.n, 2); assert.equal(r.edited.avgR, 1); assert.equal(r.widerStop.n, 1); assert.equal(r.kept.reliable, false);
});

test('показатели на выходе: результат по цвету каждого индикатора и по смене цвета за сделку', () => {
  const r = compareReport([t(2, snap('green')), t(1, snap('green', ['rsi'])), t(-1, snap('red', ['macd', 'rsi'])), t(-1)]);
  assert.equal(r.snapshots, 3); assert.equal(r.lights.macd.green.n, 2); assert.equal(r.lights.macd.green.avgR, 1.5); assert.equal(r.lights.macd.red.avgR, -1);
  assert.equal(r.lights.rsi.yellow.n, 3); assert.equal(r.flipped.n, 2); assert.equal(r.notFlipped.n, 1); assert.equal(r.notFlipped.avgR, 2);
});

test('пустой журнал не ломает отчёт', () => {
  const r = compareReport([]);
  assert.equal(r.total, 0); assert.equal(r.kept.avgR, null); assert.equal(r.snapshots, 0);
});
