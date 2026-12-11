import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, closedOnly } from '../src/engine/scan.js';

const c = (n, closedLast) => Array.from({ length: n }, (_, i) => ({ t: i, o: 1, h: 2, l: 0.5, c: 1.5, closed: i === n - 1 ? closedLast : true }));
test('формирующаяся свеча отбрасывается для сигнала, свечи без признака не трогаются', () => {
  assert.equal(closedOnly(c(5, false)).length, 4); assert.equal(closedOnly(c(5, true)).length, 5);
  const plain = [{ t: 1, o: 1, h: 1, l: 1, c: 1 }, { t: 2, o: 1, h: 1, l: 1, c: 1 }]; assert.equal(closedOnly(plain).length, 2);
  assert.deepEqual(closedOnly([]), []); assert.equal(closedOnly(null), null);
});
test('judge передаёт в расчёт сигнала только закрытые свечи, а в результат полный набор для графика', () => {
  let seen = null;
  const evalFn = (byTf) => { seen = byTf; return { overall: 'green', detail: { '15m': { ema: 'green' } }, consensus: 1, atr: 1, price: 100, indicators: {} }; };
  const full = c(40, false);
  const r = judge({ id: 'A', name: 'A', market: 'crypto', price: 100 }, { '15m': full }, 'short', { evalFn });
  assert.equal(seen['15m'].length, 39); assert.ok(r); assert.equal(r.byTf['15m'].length, 40); assert.equal(r.main.length, 40);
});
