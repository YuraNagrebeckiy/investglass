import test from 'node:test';
import assert from 'node:assert/strict';
import { specsFrom } from '../src/data/moex.js';
import { buildPosition } from '../src/engine/position.js';
import { setSpecs, clearSpecs } from '../src/engine/specs.js';

test('правила Мосбиржи: лот и шаг цены берутся только числовые и положительные', () => {
  const m = specsFrom([{ id: 'SBER', lot: 10, tick: 0.01 }, { id: 'BAD', lot: 0, tick: 0.01 }, { id: 'NOTICK', lot: 1 }, { lot: 1, tick: 1 }, null]);
  assert.deepEqual(Object.keys(m), ['SBER']); assert.equal(m.SBER.lot, 10); assert.equal(m.SBER.tick, 0.01); assert.deepEqual(specsFrom(undefined), {});
});
test('расчёт позиции по акции: объём кратен лоту из реестра', () => {
  clearSpecs(); setSpecs('stock', specsFrom([{ id: 'SBER', lot: 10, tick: 0.01 }]));
  const r = { id: 'SBER', market: 'stock', dir: 'long', price: 300, atr: 6, horizon: 'mid' };
  const x = buildPosition(r, { equity: 100000, riskPct: 1, feeRate: 0.001, leverage: 1, open: [], cfg: { stopK: 2, tpK: 4, minRR: 1.5 } });
  assert.ok(x.qty > 0 && x.qty % 10 === 0); assert.equal(x.spec.tick, 0.01); clearSpecs();
});
