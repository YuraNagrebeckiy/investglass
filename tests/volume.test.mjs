import test from 'node:test';
import assert from 'node:assert/strict';
import { volumeRatio, lights, evaluate } from '../src/engine/signal.js';

const mk = (n, vol) => Array.from({ length: n }, (_, i) => { const b = 100 + i * 0.3 + Math.sin(i / 5); return { t: i, o: b - 0.2, h: b + 0.8, l: b - 0.8, c: b + 0.2, v: typeof vol === 'function' ? vol(i, n) : vol }; });
test('относительный объём берётся по завершённой предпоследней свече, формирующаяся не мешает', () => {
  assert.ok(Math.abs(volumeRatio(mk(60, 100)) - 1) < 1e-9);
  assert.ok(volumeRatio(mk(60, (i, n) => (i === n - 2 ? 30 : 100))) < 0.31);
  assert.ok(Math.abs(volumeRatio(mk(60, (i, n) => (i === n - 1 ? 1 : 100))) - 1) < 1e-9);
});
test('нет объёмов или мало истории: NaN, а не ноль', () => {
  assert.ok(Number.isNaN(volumeRatio(mk(60, 0)))); assert.ok(Number.isNaN(volumeRatio(mk(60, undefined)))); assert.ok(Number.isNaN(volumeRatio(mk(8, 100))));
});
test('объём попадает в светофор по таймфрейму и в общий результат, не меняя цвета индикаторов', () => {
  const a = lights(mk(80, 100), 'long'), b = lights(mk(80, (i, n) => (i === n - 2 ? 20 : 100)), 'long');
  assert.equal(a.macd, b.macd); assert.equal(a.ema, b.ema); assert.equal(a.rsi, b.rsi); assert.ok(b.volRatio < 0.25);
  const ev = evaluate({ '1h': mk(80, 100), '1d': mk(80, 100) }, 'long', 'mid');
  assert.ok(Math.abs(ev.volRatio - 1) < 1e-9);
});
