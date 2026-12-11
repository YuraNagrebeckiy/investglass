import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, MIN_VOL_RATIO } from '../src/engine/scan.js';

const cs = Array.from({ length: 40 }, (_, i) => ({ t: i, o: 1, h: 2, l: 0.5, c: 1.5, v: 100 }));
const mkEval = (volRatio) => () => ({ overall: 'green', detail: { '15m': { ema: 'green' } }, consensus: 1, atr: 1, price: 100, indicators: {}, volRatio });
const a = { id: 'A', name: 'A', market: 'crypto', price: 100 };
test('сигнал с очень малым объёмом не показывается, нормальный и неизвестный объём проходят', () => {
  assert.equal(judge(a, { '15m': cs }, 'short', { evalFn: mkEval(MIN_VOL_RATIO - 0.1) }), null);
  const ok = judge(a, { '15m': cs }, 'short', { evalFn: mkEval(0.9) }); assert.ok(ok); assert.equal(ok.volRatio, 0.9);
  const unk = judge(a, { '15m': cs }, 'short', { evalFn: mkEval(NaN) }); assert.ok(unk); assert.equal(unk.volRatio, null);
});
