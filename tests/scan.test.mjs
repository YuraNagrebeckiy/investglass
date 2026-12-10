import test from 'node:test';
import assert from 'node:assert/strict';
import { netRR, judge, runScan, HZ, tfList } from '../src/engine/scan.js';

const green = { overall: 'green', indicators: { macd: 'green', ema: 'green', rsi: 'green' }, consensus: 0.9, atr: 2, price: 100, detail: { '1h': { macd: 'green', ema: 'green', rsi: 'green', rsiValue: 55 }, '1d': { macd: 'green', ema: 'green', rsi: 'green', rsiValue: 55 } } };
const asset = (o = {}) => ({ id: 'X', name: 'X', market: 'stock', price: 100, fee: 0.001, ...o });
const bars = Array.from({ length: 60 }, (_, i) => ({ t: i, o: 1, h: 2, l: 0.5, c: 1.5, v: 1 }));

test('netRR уменьшается с комиссией', () => {
  assert.ok(netRR(100, 2, 2, 4, 0) > netRR(100, 2, 2, 4, 0.01));
  assert.equal(netRR(100, 2, 2, 4, 0), 2);
});
test('judge: зелёный сигнал проходит, стоп и цель по ATR', () => {
  const r = judge(asset(), { '1h': bars, '1d': bars }, 'mid', { evalFn: () => green });
  assert.equal(r.dir, 'long'); assert.equal(r.stop, 96); assert.equal(r.tp, 108); assert.ok(r.rr >= 1.5);
});
test('judge: жёлтый или красный сигнал отбрасывается', () => {
  assert.equal(judge(asset(), { '1h': bars }, 'mid', { evalFn: () => ({ ...green, overall: 'yellow' }) }), null);
});
test('judge: слишком большая комиссия убирает идею', () => {
  assert.equal(judge(asset({ fee: 0.05 }), { '1h': bars }, 'mid', { evalFn: () => green }), null);
});
test('judge: красная EMA на старшем таймфрейме отбрасывает', () => {
  const ev = { ...green, detail: { ...green.detail, '1d': { ...green.detail['1d'], ema: 'red' } } };
  assert.equal(judge(asset(), { '1h': bars }, 'mid', { evalFn: () => ev }), null);
});
test('judge: Short помечается маржой для акций и отключается', () => {
  const evalFn = (_b, dir) => (dir === 'short' ? green : { ...green, overall: 'red' });
  assert.equal(judge(asset(), {}, 'mid', { evalFn }).needMargin, true);
  assert.equal(judge(asset(), {}, 'mid', { evalFn, allowShort: false }), null);
  assert.equal(judge(asset({ market: 'crypto' }), {}, 'mid', { evalFn }).needMargin, false);
});
test('judge: мало таймфреймов для среднесрока не проходит', () => {
  const ev = { ...green, detail: { '1h': green.detail['1h'] } };
  assert.equal(judge(asset(), {}, 'mid', { evalFn: () => ev }), null);
});
test('runScan: считает прогресс, сортирует, переживает сбои загрузки', async () => {
  const assets = [asset({ id: 'A', name: 'A' }), asset({ id: 'B', name: 'B' }), asset({ id: 'C', name: 'C' })];
  const load = async (a, tf) => { if (a.id === 'C') throw new Error('нет'); return bars; };
  const evalFn = (byTf, dir) => (dir === 'long' ? { ...green, consensus: byTf['1h'] ? 0.7 : 0.9 } : { ...green, overall: 'red' });
  let ticks = 0;
  const { results, stats } = await runScan(assets, 'mid', { load, evalFn, onProgress: () => { ticks++; } });
  assert.equal(stats.total, 3); assert.equal(stats.done, 3); assert.equal(stats.noData, 1); assert.equal(results.length, 2); assert.equal(ticks, 3);
});
test('runScan: отмена останавливает просмотр', async () => {
  const assets = Array.from({ length: 20 }, (_, i) => asset({ id: 'S' + i, name: 'S' + i }));
  let n = 0;
  const { stats } = await runScan(assets, 'long', { load: async () => bars, evalFn: () => green, concurrency: 1, isCancelled: () => n++ >= 3 });
  assert.ok(stats.done < 20); assert.equal(stats.cancelled, true);
});
test('настоящий evaluate на искусственных данных не падает', async () => {
  let p = 100; const cs = Array.from({ length: 260 }, (_, i) => { p *= 1 + Math.sin(i / 7) * 0.004 + 0.001; return { t: i, o: p * 0.999, h: p * 1.004, l: p * 0.996, c: p, v: 1 }; });
  const r = judge(asset(), Object.fromEntries(tfList('mid').map((t) => [t, cs])), 'mid');
  assert.ok(r === null || (r.stop > 0 && r.tp > 0 && Array.isArray(r.tfs)));
  assert.equal(Object.keys(HZ).length, 3);
});
