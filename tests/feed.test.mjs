import assert from 'node:assert/strict';
import { createFeed, paged, classFrom, TFS } from '../src/feed.js';
import * as cache from '../src/engine/resultcache.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function series(n, step, endT, seed) { const R = rng(seed), cs = []; let p = 100; for (let i = 0; i < n; i++) { const o = p, c = o * (1 + 0.0004 + (R() - 0.5) * 0.03); cs.push({ t: endT - (n - i) * step, o, h: Math.max(o, c) * 1.004, l: Math.min(o, c) * 0.996, c, v: 1000 + R() * 500, closed: true }); p = c; } return cs; }
const NOW = Date.UTC(2026, 11, 14, 12), S = NOW / 1000, STEP = { '10m': 600, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2678400 };
const fl = async () => ({});

// классы
assert.equal(classFrom('crypto'), 'crypto'); assert.equal(classFrom('stocks', 'funds'), 'fund'); assert.equal(classFrom('stocks', 'metals'), 'metal'); assert.equal(classFrom('stocks', ''), 'stock'); assert.equal(classFrom('fx'), 'fx');
assert.ok(!TFS.moex.includes('4h') && TFS.crypto.includes('4h'));

// постраничная загрузка
const all = Array.from({ length: 1230 }, (_, i) => ({ t: i, o: 1, h: 1, l: 1, c: 1, v: 1 })), pages = [];
const got = await paged(async (start) => { pages.push(start); return all.slice(start, start + 500); });
assert.equal(got.length, 1230); assert.deepEqual(pages, [0, 500, 1000]);
const loop = await paged(async () => all.slice(0, 500)); assert.equal(loop.length, 500); // источник игнорирует смещение: цикла нет

// крипта: все таймфреймы загружаются один раз, результат кладётся в общий кэш
let calls = 0; const seen = [];
const feed = createFeed({ now: () => NOW, fee: async () => 0.001, flags: fl, load: async (cls, id, tf) => { calls++; seen.push(tf); return { candles: series(320, STEP[tf], S, 5) }; } });
const a = await feed.analyze({ market: 'crypto', id: 'BTC-USDT', name: 'BTC' });
assert.deepEqual([...seen].sort(), [...TFS.crypto].sort()); assert.equal(Object.keys(a.errors).length, 0);
assert.notEqual(a.results.mid.quality.status, 'insufficient'); assert.equal(cache.get('crypto', 'BTC-USDT', 'mid', { now: NOW }), a.results.mid);
const before = calls; await feed.analyze({ market: 'crypto', id: 'BTC-USDT' }); assert.equal(calls, before); // свечи из памяти
// те же свечи дают ту же подпись
const b = await feed.analyze({ market: 'crypto', id: 'BTC-USDT' }); assert.ok(cache.sameInputs(a.results.mid, b.results.mid));

// Мосбиржа: 4h не запрашивается, строится из часовых
const seenM = [];
const fm = createFeed({ now: () => NOW, flags: fl, load: async (cls, id, tf) => { seenM.push(tf); return { candles: series(tf === '1h' ? 2400 : 320, STEP[tf], S, 7) }; } });
const m = await fm.analyze({ market: 'stocks', id: 'SBER' });
assert.ok(!seenM.includes('4h')); assert.equal(m.results.mid.quality.tfs['4h'].derived, '1h'); assert.ok(m.results.mid.quality.tfs['4h'].bars >= 200, 'блоков 4h: ' + m.results.mid.quality.tfs['4h'].bars);
assert.notEqual(m.results.mid.quality.status, 'insufficient');

// ошибка одного таймфрейма не роняет анализ и не даёт сигнала
const fe = createFeed({ now: () => NOW, flags: fl, load: async (cls, id, tf) => { if (tf === '1d') throw new Error('нет связи'); return { candles: series(320, STEP[tf], S, 5) }; } });
const e = await fe.analyze({ market: 'crypto', id: 'X' });
assert.ok(e.errors['1d']); assert.equal(e.results.mid.quality.status, 'insufficient'); assert.equal(e.results.mid.verdict, 'NO_TRADE'); assert.notEqual(e.results.short.quality.status, 'unsupported');
// повтор после ошибки снова идёт в сеть
let n2 = 0; const fr = createFeed({ now: () => NOW, flags: fl, load: async () => { n2++; throw new Error('x'); } }); await fr.analyze({ market: 'crypto', id: 'Y' }); const first = n2; await fr.analyze({ market: 'crypto', id: 'Y' }); assert.ok(n2 > first);

// валюта с источником только закрытия
const fx = createFeed({ now: () => NOW, flags: fl, load: async (cls, id, tf) => ({ candles: series(320, STEP[tf], S, 9), closeOnly: tf === '1d' }) });
const x = await fx.analyze({ market: 'fx', id: 'USDRUB' }); assert.equal(x.results.mid.quality.status, 'insufficient');
// облигации ядро не считает и ничего не грузит
let nb = 0; const fb = createFeed({ now: () => NOW, flags: fl, load: async () => { nb++; return { candles: [] }; } });
const bd = await fb.analyze({ market: 'bond', id: 'OFZ' }); assert.equal(nb, 0); assert.equal(bd.results.mid.quality.status, 'unsupported');
console.log('feed OK');
