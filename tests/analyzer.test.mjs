import assert from 'node:assert/strict';
import { horizonSpec, HORIZON_KEYS, groupOf } from '../src/engine/horizons.js';
import { resample4h, mskHour } from '../src/engine/resample.js';
import { closedOnly, analyzeHorizon, analyzeAll, tfValues } from '../src/engine/analyzer.js';
import * as cache from '../src/engine/resultcache.js';
import { lights, PRESETS } from '../src/engine/signal.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// Ряд свечей: drift за свечу, шум, шаг по времени в секундах, конец ряда ровно перед now.
function series(n, drift, noise, seed, step, endT, closed = true) {
  const R = rng(seed), cs = []; let p = 100;
  for (let i = 0; i < n; i++) { const o = p, c = o * (1 + drift + (R() - 0.5) * noise), h = Math.max(o, c) * (1 + R() * noise / 3), l = Math.min(o, c) * (1 - R() * noise / 3); cs.push({ t: endT - (n - i) * step, o, h, l, c, v: 1000 + R() * 500, closed }); p = c; }
  return cs;
}
const NOW = Date.UTC(2026, 11, 14, 12, 0, 0), S = NOW / 1000;
const up = (n, step, seed = 1) => series(n, 0.003, 0.02, seed, step, S);
const down = (n, step, seed = 2) => series(n, -0.003, 0.02, seed, step, S);

// 1. Горизонты используют свои таймфреймы
const sp = Object.fromEntries(HORIZON_KEYS.map((h) => [h, horizonSpec('crypto', h)]));
assert.deepEqual(sp.short.tfs, ['1h', '4h', '15m']); assert.deepEqual(sp.mid.tfs, ['4h', '1d', '1h']); assert.deepEqual(sp.long.tfs, ['1d', '1w', '1M']);
assert.deepEqual(horizonSpec('stock', 'short').tfs, ['1h', '4h', '10m']);
assert.equal(horizonSpec('stock', 'mid').derived['4h'], '1h');
assert.equal(groupOf('metal'), 'moex'); assert.equal(horizonSpec('bond', 'mid').unsupported, true);
assert.ok(new Set(HORIZON_KEYS.map((h) => sp[h].stopK)).size === 3);

// 2. 4h из часовых свечей (Москва): блоки до 14, 14 до 18, с 18
const day0 = Date.UTC(2026, 11, 10, 0, 0, 0) / 1000 - 10800;
const h1 = []; for (let h = 10; h <= 23; h++) h1.push({ t: day0 + h * 3600, o: 100 + h, h: 110 + h, l: 90 + h, c: 101 + h, v: 10 });
const r4 = resample4h(h1);
assert.equal(r4.length, 3); assert.deepEqual(r4.map((x) => x.n), [4, 4, 6]);
assert.equal(r4[0].o, 110); assert.equal(r4[0].c, 101 + 13); assert.equal(r4[0].h, 110 + 13); assert.equal(r4[0].l, 90 + 10); assert.equal(r4[0].v, 40);
assert.equal(mskHour(r4[1].t), 14); assert.equal(r4[0].end, day0 + 14 * 3600); assert.equal(r4[2].end, day0 + 24 * 3600); assert.equal(r4[0].derived, '1h');

// 3. Незакрытая свеча
const c1 = series(50, 0.001, 0.01, 3, 3600, S, true); c1[49].closed = false;
assert.equal(closedOnly(c1, '1h', NOW).dropped, 1);
const c2 = series(50, 0.001, 0.01, 3, 3600, S).map((x) => { const y = { ...x }; delete y.closed; return y; });
c2[49].t = S - 600; // свеча 1h началась 10 минут назад
const k2 = closedOnly(c2, '1h', NOW); assert.equal(k2.dropped, 1); assert.equal(k2.known, false);
assert.equal(closedOnly(r4, '4h', (r4[2].end + 5) * 1000).dropped, 0); assert.equal(closedOnly(r4, '4h', (r4[2].end - 5) * 1000).dropped, 1);

// 4. Недостаток истории не даёт сигнала
const few = analyzeHorizon({ market: 'crypto', id: 'X', hz: 'mid', now: NOW, byTf: { '4h': up(120, 14400), '1d': up(120, 86400) } });
assert.equal(few.verdict, 'NO_TRADE'); assert.equal(few.quality.status, 'insufficient'); assert.ok(/EMA 200/.test(few.reasons[0]));
const none = analyzeHorizon({ market: 'crypto', id: 'X', hz: 'long', now: NOW, byTf: {} });
assert.equal(none.verdict, 'NO_TRADE'); assert.equal(none.quality.status, 'insufficient');
// В кратком горизонте EMA 200 необязательна: оценка идёт, качество limited
const sh = analyzeHorizon({ market: 'crypto', id: 'X', hz: 'short', now: NOW, byTf: { '1h': up(120, 3600), '4h': up(120, 14400) } });
assert.notEqual(sh.quality.status, 'insufficient'); assert.ok(sh.quality.reasons.some((r) => /EMA 200/.test(r)));

// 5. Совпадение со signal.js при достаточной истории (средний горизонт, Long и Short)
for (const [mk, preset] of [['crypto', PRESETS.crypto], ['stock', PRESETS.stocks]]) for (const gen of [up, down]) {
  const byTf = { '4h': gen(320, 14400, 5), '1d': gen(320, 86400, 6) };
  const r = analyzeHorizon({ market: mk, id: 'P', hz: 'mid', now: NOW, byTf });
  assert.equal(r.quality.status === 'insufficient', false, r.quality.reasons.join());
  const map = { green: 'green', yellow: 'yellow', red: 'red' };
  for (const tf of ['4h', '1d']) for (const dir of ['long', 'short']) {
    const L = lights(byTf[tf], dir, preset), M = r.tfs[tf].lights[dir];
    assert.equal(M.ema, map[L.ema], `ema ${mk} ${tf} ${dir}`); assert.equal(M.macd, map[L.macd], `macd ${mk} ${tf} ${dir}`); assert.equal(M.rsi, map[L.rsi], `rsi ${mk} ${tf} ${dir}`);
  }
}

// 6. Long и Short независимы, горизонты независимы
const byUp = { '4h': up(320, 14400, 5), '1d': up(320, 86400, 6), '1h': up(320, 3600, 7) };
const ru = analyzeHorizon({ market: 'crypto', id: 'U', hz: 'mid', now: NOW, byTf: byUp });
assert.ok(ru.scores.long > ru.scores.short); assert.ok(!/SHORT/.test(ru.verdict));
const rd = analyzeHorizon({ market: 'crypto', id: 'D', hz: 'mid', now: NOW, byTf: { '4h': down(320, 14400, 5), '1d': down(320, 86400, 6), '1h': down(320, 3600, 7) } });
assert.ok(rd.scores.short > rd.scores.long); assert.ok(!/LONG/.test(rd.verdict));
const all1 = analyzeAll({ market: 'crypto', id: 'U', now: NOW, byTf: { ...byUp, '15m': up(320, 900, 8), '1w': up(320, 604800, 9), '1d': up(320, 86400, 6) } });
const { '1h': _drop, ...noHour } = byUp;
const all2 = analyzeAll({ market: 'crypto', id: 'U', now: NOW, byTf: { ...noHour, '1w': up(320, 604800, 9) } });
assert.equal(all1.mid.signature.split('|')[0], all2.mid.signature.split('|')[0]);
assert.equal(all2.short.quality.status, 'insufficient'); assert.equal(all2.short.verdict, 'NO_TRADE');
assert.notEqual(all2.mid.quality.status, 'insufficient');
for (const h of HORIZON_KEYS) assert.deepEqual(Object.keys(all1[h].quality.tfs), horizonSpec('crypto', h).tfs);

// 7. Мосбиржа: 4h строится из часовых и помечается
const moexH1 = series(900, 0.002, 0.01, 11, 3600, S);
const rm = analyzeHorizon({ market: 'stock', id: 'SBER', hz: 'mid', now: NOW, byTf: { '1h': moexH1, '1d': up(320, 86400, 12) } });
assert.equal(rm.quality.tfs['4h'].derived, '1h'); assert.ok(rm.quality.reasons.some((r) => /построен из 1h/.test(r)));

// 8. Источник только с ценой закрытия не даёт сигнала
const co = analyzeHorizon({ market: 'fx', id: 'USDRUB', hz: 'mid', now: NOW, byTf: { '4h': up(320, 14400, 5), '1d': up(320, 86400, 6) }, meta: { '1d': { closeOnly: true } } });
assert.equal(co.quality.status, 'insufficient'); assert.equal(co.verdict, 'NO_TRADE');

// 9. Облигации не считаются этим ядром
const bd = analyzeHorizon({ market: 'bond', id: 'OFZ', hz: 'mid', now: NOW, byTf: byUp });
assert.equal(bd.quality.status, 'unsupported'); assert.equal(bd.verdict, 'NO_TRADE');

// 10. Кэш: один результат для всех модулей
cache.clear(); cache.put(ru);
assert.equal(cache.get('crypto', 'U', 'mid', { now: NOW + 1000 }), ru); assert.equal(cache.get('crypto', 'U', 'short'), null);
assert.equal(cache.get('crypto', 'U', 'mid', { maxAgeMs: 10, now: NOW + 1000 }), null);
assert.ok(cache.sameInputs(ru, analyzeHorizon({ market: 'crypto', id: 'U', hz: 'mid', now: NOW, byTf: byUp })));

// 11. Положительные пути и правильные стоп и тейк для Long и Short (параметры подобраны перебором и фиксированы)
const mk3 = (sgn, dr, nz, seed) => ({ '4h': series(320, sgn * dr, nz, seed, 14400, S), '1d': series(320, sgn * dr, nz, seed + 100, 86400, S), '1h': series(320, sgn * dr, nz, seed + 200, 3600, S) });
const lg = analyzeHorizon({ market: 'crypto', id: 'L', hz: 'mid', now: NOW, byTf: mk3(1, 0.0004, 0.03, 34) });
assert.equal(lg.verdict, 'LONG'); assert.ok(lg.plan.stop < lg.plan.entry && lg.plan.entry < lg.plan.tp); assert.ok(lg.plan.rrNet >= lg.spec.minRR);
const st = analyzeHorizon({ market: 'crypto', id: 'S', hz: 'mid', now: NOW, byTf: mk3(-1, 0.0004, 0.02, 29) });
assert.equal(st.verdict, 'SHORT'); assert.ok(st.plan.stop > st.plan.entry && st.plan.entry > st.plan.tp);
const ss = analyzeHorizon({ market: 'crypto', id: 'SS', hz: 'mid', now: NOW, byTf: mk3(-1, 0.0004, 0.02, 63) });
assert.equal(ss.verdict, 'STRONG_SHORT');
// Низкий объём отменяет сигнал, а не оставляет его
const lowV = mk3(1, 0.0004, 0.03, 34); lowV['4h'] = lowV['4h'].map((c, i, a) => (i === a.length - 2 ? { ...c, v: 1 } : c));
assert.equal(analyzeHorizon({ market: 'crypto', id: 'L', hz: 'mid', now: NOW, byTf: lowV }).verdict, 'NO_TRADE');
console.log('verdicts', ru.verdict, ru.strength, rd.verdict, rd.strength, 'OK');
