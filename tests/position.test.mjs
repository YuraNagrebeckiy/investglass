import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPosition, openRisk, floorTo, LIMITS } from '../src/engine/position.js';
import { sealOf, checkSeal, fnv } from '../src/engine/lock.js';

const cfg = { stopK: 2, tpK: 4, minRR: 1.5 };
const r = { id: 'SBER', name: 'Сбер', market: 'stock', dir: 'long', price: 300, atr: 6, horizon: 'mid', needMargin: false };
const base = { equity: 100000, riskPct: 1, feeRate: 0.001, leverage: 1, open: [], cfg };

test('обычный расчёт: убыток с комиссиями не выше риска, все жёсткие проверки пройдены', () => {
  const x = buildPosition(r, base);
  assert.equal(x.ok, true); assert.ok(x.qty > 0 && Number.isInteger(x.qty));
  assert.ok(x.p.lossNet <= 1000 * 1.001); assert.ok(x.p.stop < r.price && x.p.tp > r.price);
});
test('риск выше лимита в строгом режиме блокирует запись', () => {
  const x = buildPosition(r, { ...base, riskPct: 5, strict: true });
  assert.equal(x.ok, false); assert.equal(x.checks.find((c) => c.id === 'riskCap').ok, false);
});
test('суммарный риск открытых позиций выше лимита в строгом режиме блокирует запись', () => {
  const open = [{ status: 'open', market: 'stocks', symbol: 'GAZP', dir: 'long', price: 100, stop: 90, qty: 1, plan: { lossNet: 5500 } }];
  const x = buildPosition(r, { ...base, open, strict: true });
  assert.equal(x.ok, false); assert.equal(x.checks.find((c) => c.id === 'openRisk').ok, false);
});
test('риск открытых позиций другой валюты не учитывается', () => {
  const open = [{ status: 'open', market: 'crypto', symbol: 'BTC-USDT', dir: 'long', price: 1, stop: 0.9, qty: 1e6, plan: { lossNet: 1e6 } }];
  assert.equal(openRisk(open, 'stock'), 0); assert.equal(buildPosition(r, { ...base, open }).ok, true);
});
test('дубль открытой позиции блокируется', () => {
  const x = buildPosition(r, { ...base, open: [{ status: 'open', market: 'stocks', symbol: 'SBER', dir: 'long', price: 1, stop: 0.9, qty: 1 }] });
  assert.equal(x.ok, false); assert.equal(x.checks.find((c) => c.id === 'dup').ok, false);
});
test('слишком маленькая сумма даёт нулевой объём и блок', () => {
  const x = buildPosition(r, { ...base, equity: 200 });
  assert.equal(x.qty, 0); assert.equal(x.ok, false);
});
test('комиссия, которая съедает прибыль, блокирует по R:R', () => {
  assert.equal(buildPosition(r, { ...base, feeRate: 0.05 }).checks.find((c) => c.id === 'rr').ok, false);
});
test('short по акции даёт предупреждение, но не блок', () => {
  const x = buildPosition({ ...r, dir: 'short', needMargin: true }, base);
  assert.equal(x.checks.find((c) => c.id === 'margin').hard, false); assert.equal(x.ok, true);
});
test('floorTo округляет вниз без ошибки плавающей точки', () => { assert.equal(floorTo(0.30000000000000004, 0.1), 0.3); assert.equal(floorTo(7.99, 1), 7); });
test('печать: совпадает, ломается при смене стопа', async () => {
  const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  const j = await import('../src/journal.js');
  const rec = j.add({ market: 'stocks', symbol: 'SBER', dir: 'long', price: 300, stop: 288, tp: 324, qty: 83, equity: 100000, locked: true });
  assert.equal(checkSeal(j.all()[0]), 'ok'); assert.equal(rec.seal, sealOf(rec)); assert.equal(fnv('a').length, 8);
  const a = j.all(); a[0].stop = 100; localStorage.setItem('ig_journal', JSON.stringify(a));
  assert.equal(checkSeal(j.all()[0]), 'broken');
  assert.equal(checkSeal({ locked: false }), 'none'); assert.equal(LIMITS.maxRiskPct, 2);
});
