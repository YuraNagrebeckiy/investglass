import test from 'node:test';
import assert from 'node:assert/strict';
import { setSpecs, getSpec, clearSpecs } from '../src/engine/specs.js';
import { parseSpecs } from '../src/data/okx.js';
import { buildPosition } from '../src/engine/position.js';

test('разбор правил OKX: берутся только пары к USDT с шагами, поля числовые', () => {
  const m = parseSpecs([{ instId: 'BTC-USDT', lotSz: '0.00000001', tickSz: '0.1', minSz: '0.00001' }, { instId: 'ETH-BTC', lotSz: '1', tickSz: '1', minSz: '1' }, { instId: 'X-USDT', lotSz: '0', tickSz: '1', minSz: '1' }, null]);
  assert.deepEqual(Object.keys(m), ['BTC-USDT']); assert.equal(m['BTC-USDT'].tick, 0.1); assert.equal(m['BTC-USDT'].minQty, 0.00001); assert.deepEqual(parseSpecs(null), {});
});
test('реестр правил: поиск по рынку и коду, очистка', () => {
  clearSpecs(); setSpecs('crypto', { 'BTC-USDT': { lot: 1e-8, tick: 0.1 }, bad: 5 });
  assert.equal(getSpec('crypto', 'BTC-USDT').tick, 0.1); assert.equal(getSpec('stock', 'BTC-USDT'), null); assert.equal(getSpec('crypto', 'bad'), null);
  clearSpecs(); assert.equal(getSpec('crypto', 'BTC-USDT'), null);
});
test('расчёт позиции берёт правила из реестра, если их нет в результате сканера', () => {
  clearSpecs(); setSpecs('crypto', { 'BTC-USDT': { lot: 0.001, tick: 0.5, minQty: 100 } });
  const r = { id: 'BTC-USDT', market: 'crypto', dir: 'long', price: 90000, atr: 1500, horizon: 'mid' };
  const o = { equity: 10000, riskPct: 1, feeRate: 0.001, leverage: 1, open: [], cfg: { stopK: 2, tpK: 4, minRR: 1.5 } };
  const x = buildPosition(r, o);
  assert.equal(x.spec.tick, 0.5); assert.equal(x.checks.find((q) => q.id === 'minQty').ok, false); assert.equal(x.ok, false);
  clearSpecs(); assert.ok(buildPosition(r, o).checks.find((q) => q.id === 'spec'));
});
