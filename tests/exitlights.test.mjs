import test from 'node:test';
import assert from 'node:assert/strict';
import { exitSnapshot } from '../src/engine/exitlights.js';

const bars = (n, f) => Array.from({ length: n }, (_, i) => { const c = f(i); return { t: 1_700_000_000 + i * 3600, o: c - 0.2, h: c + 0.6, l: c - 0.6, c, v: 100 + (i % 7) }; });
const rec = (o = {}) => ({ id: 1, ts: new Date((1_700_000_000 + 100 * 3600) * 1000).toISOString(), market: 'crypto', symbol: 'X', dir: 'long', price: 100, stop: 96, tp: 108, lights: { macd: 'green', ema: 'green', rsi: 'green', overall: 'green' }, ...o });

test('снимок на выходе: светофор по свечам до выхода, светофор на входе и что изменилось', () => {
  const up = bars(250, (i) => 100 + i * 0.3), atMs = (1_700_000_000 + 200 * 3600) * 1000;
  const s = exitSnapshot({ rec: rec(), candles: up, exitPrice: 108, atMs, tf: '1h' });
  assert.equal(s.v, 1); assert.equal(s.tf, '1h'); assert.equal(s.price, 108);
  assert.ok(s.lights && ['green', 'yellow', 'red'].includes(s.lights.macd));
  assert.equal(s.entryLights.overall, 'green'); assert.equal(s.heldH, 100);
  assert.ok(Array.isArray(s.changed)); assert.ok(Number.isFinite(s.rsiValue));
});

test('свечи после выхода не используются', () => {
  const cs = bars(250, (i) => (i < 150 ? 100 + i * 0.3 : 145 - (i - 150) * 2)), atMs = (1_700_000_000 + 149 * 3600) * 1000;
  const early = exitSnapshot({ rec: rec(), candles: cs, exitPrice: 140, atMs, tf: '1h' }), all = exitSnapshot({ rec: rec(), candles: cs, exitPrice: 140, atMs: (1_700_000_000 + 249 * 3600) * 1000, tf: '1h' });
  assert.notEqual(early.rsiValue, all.rsiValue);
});

test('мало свечей: снимок без индикаторов и с пояснением, без ошибки', () => {
  const s = exitSnapshot({ rec: rec(), candles: bars(10, (i) => 100 + i), exitPrice: 100, atMs: (1_700_000_000 + 20 * 3600) * 1000, tf: '1h' });
  assert.equal(s.lights, null); assert.match(s.note, /мало/); assert.deepEqual(s.changed, []);
  assert.equal(exitSnapshot({ rec: rec({ lights: undefined }), candles: [], exitPrice: 1, atMs: 1, tf: '1d' }).entryLights, null);
});
