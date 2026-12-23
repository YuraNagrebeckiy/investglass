import test from 'node:test';
import assert from 'node:assert/strict';
import { runCoreScan } from '../src/engine/corescan.js';

const NOW = 1.7e12, G = { ema: 'green', macd: 'green', rsi: 'green' };
const mk = (id, adx = 30) => ({
  core: 'core-1', market: 'crypto', id, hz: 'short', dir: 'short', verdict: 'SHORT', strength: 93, calcAt: NOW, quality: { status: 'ok' },
  spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } }, plan: { entry: 100, stop: 103, tp: 94, atr: 2, stopK: 1.5, tpK: 3, rrNet: 2.2, minRR: 1.5 },
  tfs: { '1h': { values: { volRatio: 1.2, rsi: 45, t: 1 }, lights: { short: { ...G } } }, '4h': { values: {}, lights: { short: { ...G } } }, '15m': { values: { rsi: 45 }, lights: { short: { ...G } } } },
  ext: { adx: { adx, pdi: 10, mdi: 25 }, struct: { ok: true, quality: 'pullback', reasons: [] }, levels: { supports: [], resistances: [] } },
});
const candles = Array.from({ length: 40 }, (_, i) => ({ t: i, o: 100, h: 101, l: 99, c: 100 }));
const analyze = (inp) => (inp.id === 'A' ? mk('A') : inp.id === 'B' ? mk('B', 15) : { verdict: 'WAIT' });
const assets = ['A', 'B', 'C', 'D'].map((id) => ({ id, name: id, market: 'crypto', fee: 0.001, load: async () => candles }));
const load = (a, tf) => (a.id === 'D' ? Promise.reject(new Error('нет')) : a.load(tf));

test('сканер на ядре: допущенный актив получает оценку, недопущенный попадает в причины, без сигнала и без данных не показываются', async () => {
  const out = await runCoreScan(assets, 'short', { load, analyze, now: NOW });
  assert.equal(out.results.length, 1); assert.equal(out.results[0].id, 'A'); assert.equal(out.results[0].gateOk, true); assert.equal(out.results[0].score100, 95);
  assert.equal(out.rejected.length, 1); assert.equal(out.rejected[0].id, 'B'); assert.equal(out.rejected[0].reason, 'adx_flat');
  assert.equal(out.stats.done, 4); assert.equal(out.stats.noData, 1); assert.equal(out.stats.passed, 1); assert.equal(out.stats.rejected, 1);
});

test('сканер на ядре: запись совместима с карточкой и Telegram (светофор, уровни, свечи основного ТФ, структура)', async () => {
  const r = (await runCoreScan(assets, 'short', { load, analyze, now: NOW })).results[0];
  assert.equal(r.dir, 'short'); assert.equal(r.mainTf, '1h'); assert.equal(r.horizon, 'short'); assert.equal(r.stop, 103); assert.equal(r.tp, 94); assert.equal(r.rr, 2.2);
  assert.deepEqual(r.lights, G); assert.equal(r.detail['1h'].rsiValue, 45); assert.equal(r.main.length, 40); assert.equal(r.structure.quality, 'pullback'); assert.equal(r.consensus, 0.95); assert.equal(r.needMargin, false);
});
