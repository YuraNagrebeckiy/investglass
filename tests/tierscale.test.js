import test from 'node:test';
import assert from 'node:assert/strict';
import { applyScale, scoreFor, SCALE } from '../src/engine/tierscale.js';
import { entryGate } from '../src/engine/entrygate.js';
import { runCoreScan, lastRejected } from '../src/engine/corescan.js';

const NOW = 1.7e12, G = { ema: 'green', macd: 'green', rsi: 'green' };
const mk = (o = {}) => ({
  core: 'core-1', market: 'crypto', id: 'X', hz: 'short', dir: 'short', verdict: 'SHORT', strength: 93, calcAt: NOW, quality: { status: 'ok' },
  spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } }, plan: { entry: 100, atr: 2, stopK: 1.5, tpK: 3, rrNet: 2.2, minRR: 1.5 },
  tfs: { '1h': { values: { volRatio: 1.2, rsi: 45, t: 1 }, lights: { short: { ...G } } }, '4h': { values: {}, lights: { short: { ...G } } }, '15m': { values: { rsi: 45 }, lights: { short: { ...G } } } },
  ext: { adx: { adx: 30, pdi: 10, mdi: 25 }, struct: { ok: true, quality: 'pullback', reasons: [] }, levels: { supports: [], resistances: [] } }, ...o,
});
const base = (o = {}) => ({ tier: 'REJECTED', dir: 'short', news: { verdict: 'none' }, quote: { fresh: true }, negatives: [], positives: [], why: '', ...o });
const run = (an, ctx = {}, news = null) => {
  const gate = entryGate(an, 100, { now: NOW, news }), sc = scoreFor(an, 100, { news });
  return applyScale(base(ctx), an, { gate, sc });
};

test('TOP: отказов нет, оценка 75 и выше, правила входа пройдены, котировка свежая', () => {
  const r = run(mk());
  assert.equal(r.tier, 'TOP'); assert.equal(r.score100, 95); assert.equal(r.missing.length, 0); assert.ok(r.conditions.every((c) => c.ok));
  assert.equal(run(mk(), { quote: { fresh: false } }).tier, 'WATCH');
});

test('POTENTIAL: оценка 60–74 без отказов; WATCH: устранимый отказ или оценка ниже 60', () => {
  const p = mk(); p.tfs['1h'].values.volRatio = 0.6; p.ext.adx = { adx: 22, pdi: 10, mdi: 25 }; p.tfs['4h'].lights.short.macd = 'yellow'; p.ext.struct.quality = 'trend';
  const r = run(p); assert.ok(r.score100 >= SCALE.potential && r.score100 < SCALE.top, String(r.score100)); assert.equal(r.tier, 'POTENTIAL'); assert.match(r.missing[0], /Не хватает/);
  const w = mk(); w.ext.adx = { adx: 15, pdi: 10, mdi: 25 };
  const rw = run(w); assert.equal(rw.tier, 'WATCH'); assert.equal(rw.refuse.reason, 'adx_flat'); assert.equal(rw.score100, null);
});

test('отказы, говорящие что направление не подтверждено, и новости против уровня не дают', () => {
  const a = mk(); a.ext.adx = { adx: 30, pdi: 25, mdi: 10 };
  assert.equal(run(a).tier, 'REJECTED');
  const c = mk(); c.tfs['4h'].lights.short.ema = 'red';
  assert.equal(run(c).tier, 'REJECTED');
  assert.equal(run(mk(), { news: { verdict: 'against' } }, { verdict: 'against' }).tier, 'REJECTED');
  const wait = mk({ verdict: 'WAIT' }); assert.equal(run(wait).tier, 'REJECTED');
});

test('без ADX, структуры и уровней шкала не применяется: результат остаётся прежним', () => {
  const an = mk({ ext: null }), out = base({ tier: 'POTENTIAL' });
  assert.equal(applyScale(out, an, { gate: null, sc: scoreFor(an, 100) }).tier, 'POTENTIAL');
});

test('сканер запоминает недопущенные активы по горизонту для уровней в Telegram', async () => {
  const candles = Array.from({ length: 40 }, (_, i) => ({ t: i, o: 100, h: 101, l: 99, c: 100 }));
  const an = mk(); an.plan.stop = 103; an.plan.tp = 94; an.ext.adx = { adx: 15, pdi: 10, mdi: 25 };
  await runCoreScan([{ id: 'B', name: 'B', market: 'crypto', fee: 0.001 }], 'short', { load: async () => candles, analyze: () => an, now: NOW });
  assert.equal(lastRejected.short.list.length, 1); assert.equal(lastRejected.short.list[0].reason, 'adx_flat');
});
