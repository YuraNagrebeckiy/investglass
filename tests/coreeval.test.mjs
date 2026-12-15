import assert from 'node:assert/strict';
import { toEval, analyzeRow } from '../src/coreeval.js';
import { analyzeHorizon } from '../src/engine/analyzer.js';
import * as cache from '../src/engine/resultcache.js';
import { createFeed, loadTfs } from '../src/feed.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function series(n, drift, noise, seed, step, endT) { const R = rng(seed), cs = []; let p = 100; for (let i = 0; i < n; i++) { const o = p, c = o * (1 + drift + (R() - 0.5) * noise), h = Math.max(o, c) * (1 + R() * noise / 3), l = Math.min(o, c) * (1 - R() * noise / 3); cs.push({ t: endT - (n - i) * step, o, h, l, c, v: 1000 + R() * 500, closed: true }); p = c; } return cs; }
const NOW = Date.UTC(2026, 11, 14, 12), S = NOW / 1000;
const mk = (sgn, dr, nz, seed) => ({ '4h': series(320, sgn * dr, nz, seed, 14400, S), '1d': series(320, sgn * dr, nz, seed + 100, 86400, S), '1h': series(320, sgn * dr, nz, seed + 200, 3600, S) });
const base = { cls: 'crypto', id: 'T', hz: 'mid', now: NOW, fee: 0.001 };

// Long: зелёный, цвета совпадают с ядром, а ядро в кэше то же самое
const up = analyzeRow({ ...base, id: 'UP', byTf: mk(1, 0.0004, 0.03, 34) });
assert.equal(up.core.verdict, 'LONG'); assert.equal(up.res.long.overall, 'green'); assert.notEqual(up.res.short.overall, 'green');
assert.deepEqual(up.res.long.indicators, { macd: up.core.tfs['4h'].lights.long.macd, ema: up.core.tfs['4h'].lights.long.ema, rsi: up.core.tfs['4h'].lights.long.rsi });
assert.equal(cache.get('crypto', 'UP', 'mid', { now: NOW }), up.core); assert.equal(up.res.long.verdict, 'LONG'); assert.equal(up.res.short.verdict, 'WAIT');
assert.ok(up.res.long.strength > 50 && up.res.long.plan && up.res.long.plan.stop < up.res.long.plan.entry);
assert.ok(Object.keys(up.res.long.detail).join() === '4h,1d,1h' && Number.isFinite(up.res.rsi) && up.res.atrPct > 0);
// Short зеркально
const dn = analyzeRow({ ...base, id: 'DN', byTf: mk(-1, 0.0004, 0.02, 29) });
assert.equal(dn.core.verdict, 'SHORT'); assert.equal(dn.res.short.overall, 'green'); assert.equal(dn.res.long.overall, 'red');
// Данных недостаточно: нет оценки, ядро всё равно кладётся в кэш с причиной
const few = analyzeRow({ ...base, id: 'FEW', byTf: { '4h': series(120, 0.003, 0.02, 1, 14400, S), '1d': series(120, 0.003, 0.02, 2, 86400, S) } });
assert.equal(few.res, null); assert.equal(few.core.quality.status, 'insufficient'); assert.equal(toEval(few.core, 'long'), null); assert.equal(toEval(null, 'long'), null);
// Вердикт отменён низким объёмом: индикаторы зелёные, но светофор не зелёный
const lowV = mk(1, 0.0004, 0.03, 34); lowV['4h'] = lowV['4h'].map((c, i, a) => (i === a.length - 2 ? { ...c, v: 1 } : c));
const lv = analyzeRow({ ...base, id: 'LV', byTf: lowV });
assert.equal(lv.core.verdict, 'NO_TRADE'); assert.equal(lv.res.long.overall, 'yellow'); assert.equal(lv.res.long.verdict, 'NO_TRADE');
// Качество и причины передаются в интерфейс
assert.ok(['ok', 'limited'].includes(up.res.long.quality)); assert.ok(Array.isArray(up.res.long.qualityReasons));
// Все три горизонта: список и окно одного актива дают одинаковый результат при одинаковых свечах
const bt = { ...mk(1, 0.0004, 0.03, 34), '15m': series(320, 0.0004, 0.03, 8, 900, S), '1w': series(320, 0.0004, 0.03, 9, 604800, S), '1M': series(320, 0.0004, 0.03, 10, 2678400, S) };
for (const hz of ['short', 'mid', 'long']) { const a = analyzeRow({ ...base, hz, id: 'AL', byTf: bt }), b = analyzeHorizon({ market: 'crypto', id: 'AL', byTf: bt, hz, now: NOW, fee: 0.001 }); assert.equal(a.core.verdict, b.verdict); assert.equal(a.core.signature, b.signature); }
// Какие свечи грузить для горизонта, обход кэша свечей и комиссия
assert.deepEqual(loadTfs('crypto', 'mid').sort(), ['1d', '1h', '4h']); assert.deepEqual(loadTfs('stock', 'mid').sort(), ['1d', '1h']); assert.deepEqual(loadTfs('stock', 'short').sort(), ['10m', '1h']); assert.deepEqual(loadTfs('crypto', 'long').sort(), ['1M', '1d', '1w']); assert.deepEqual(loadTfs('bond', 'mid'), []);
let nf = 0; const ff = createFeed({ now: () => NOW, fee: async () => 0.002, flags: async () => ({}), load: async () => { nf++; return { candles: [] }; } });
await ff.candles('crypto', 'Z', '1h'); await ff.candles('crypto', 'Z', '1h'); assert.equal(nf, 1); await ff.candles('crypto', 'Z', '1h', { fresh: true }); assert.equal(nf, 2); assert.equal(await ff.feeFor('crypto'), 0.002);
console.log('coreeval OK');
