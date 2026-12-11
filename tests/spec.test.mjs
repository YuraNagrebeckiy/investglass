import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPosition, roundToTick, stepFor } from '../src/engine/position.js';

const cfg = { stopK: 2, tpK: 4, minRR: 1.5 };
const r = { id: 'SBER', market: 'stock', dir: 'long', price: 300, atr: 6, horizon: 'mid', needMargin: false };
const base = { equity: 100000, riskPct: 1, feeRate: 0.001, leverage: 1, open: [], cfg };

test('без правил инструмента расчёт прежний, но есть предупреждение', () => {
  const x = buildPosition(r, base);
  assert.equal(x.ok, true); const c = x.checks.find((q) => q.id === 'spec'); assert.ok(c && c.hard === false && c.ok === false);
});
test('размер лота: объём кратен лоту, шаг цены применяется к стопу и цели в безопасную сторону', () => {
  const x = buildPosition({ ...r, spec: { lot: 10, tick: 0.05 } }, base);
  assert.ok(x.qty > 0 && x.qty % 10 === 0); assert.equal(x.checks.find((q) => q.id === 'spec'), undefined);
  assert.ok(x.levels.stop <= x.plan.stop + 1e-9 && x.levels.tp <= x.plan.tp + 1e-9);
  assert.equal(Math.round(x.levels.stop / 0.05 * 1e6) % 1e6, 0);
  const s = buildPosition({ ...r, dir: 'short', needMargin: true, spec: { lot: 1, tick: 0.05 } }, base);
  assert.ok(s.levels.stop >= s.plan.stop - 1e-9 && s.levels.tp >= s.plan.tp - 1e-9);
});
test('минимальный ордер, минимальная сумма и максимальное плечо блокируют запись', () => {
  assert.equal(buildPosition({ ...r, spec: { lot: 1, minQty: 100000 } }, base).ok, false);
  assert.equal(buildPosition({ ...r, spec: { lot: 1, minNotional: 1e9 } }, base).ok, false);
  const lev = buildPosition({ ...r, spec: { lot: 1, maxLev: 0.5 } }, base);
  assert.equal(lev.checks.find((q) => q.id === 'maxLev').ok, false); assert.equal(lev.ok, false);
});
test('округление до шага цены без ошибки плавающей точки', () => {
  assert.equal(roundToTick(0.30000000000000004, 0.1), 0.3); assert.equal(roundToTick(10.07, 0.05, 'down'), 10.05); assert.equal(roundToTick(10.07, 0.05, 'up'), 10.1);
  assert.equal(roundToTick(5, 0), 5); assert.equal(stepFor('stock', 100, { lot: 10 }), 10); assert.equal(stepFor('crypto', 50000, null), 1e-4);
});
