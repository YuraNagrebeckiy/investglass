import test from 'node:test';
import assert from 'node:assert/strict';
import { entryGate, levelAhead, snapshotOf, buildDecision, GATE_DEFAULTS } from '../src/engine/entrygate.js';
import { pageAll } from '../src/engine/paging.js';

const NOW = 1e12;
const L = (e, m, r) => ({ ema: e, macd: m, rsi: r });
const mk = (dir = 'short', ext = undefined, over = {}) => ({
  core: 'core-1', market: 'crypto', id: 'XRP-USDT', hz: 'short', dir, verdict: dir === 'short' ? 'SHORT' : 'LONG', strength: 93, calcAt: NOW, quality: { status: 'ok' }, signature: 's', scores: { long: -0.9, short: 0.9 },
  spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } }, plan: { entry: 100, stop: 103, tp: 94, atr: 2, stopK: 1.5, tpK: 3, rrNet: 1.9 },
  tfs: { '1h': { values: { price: 100, atr: 2, rsi: 40, macdHist: -1.2, volRatio: 1.4, t: 111 }, lights: { short: L('green', 'green', 'green'), long: L('red', 'red', 'red') } }, '4h': { lights: { short: L('green', 'yellow', 'green') } }, '15m': { lights: { short: L('green', 'green', 'yellow') } } },
  ...(ext ? { ext } : {}), ...over,
});
const gate = (an, cfg = {}) => entryGate(an, 100, { now: NOW, scoreGate: false, ...cfg });

test('без an.ext правила входа работают как раньше', () => {
  const g = gate(mk()); assert.equal(g.ok, true); assert.equal(g.levelAtr, null);
});

test('структура против сделки блокирует вход с причиной structure; ok=null и выключатель не блокируют', () => {
  const bad = mk('short', { struct: { ok: false, reasons: ['Последний пробой структуры направлен против сделки.'] }, levels: null });
  const g = gate(bad); assert.equal(g.ok, false); assert.equal(g.reason, 'structure'); assert.match(g.text, /против сделки/);
  assert.equal(gate(mk('short', { struct: { ok: null, reasons: [] } })).ok, true);
  assert.equal(gate(mk('short', { struct: { ok: true, reasons: [] } })).ok, true);
  assert.equal(gate(bad, { structureGate: false }).ok, true);
});

test('встречный уровень ближе 1,5 ATR блокирует; дальше пропускает; уровни позади цены и с другой стороны не считаются', () => {
  const near = mk('short', { struct: { ok: true }, levels: { supports: [{ p: 97.5 }], resistances: [{ p: 100.5 }] } }); // поддержка в 1,25 ATR ниже цены
  const g = gate(near); assert.equal(g.ok, false); assert.equal(g.reason, 'level'); assert.match(g.text, /1\.3 ATR|1\.2 ATR/);
  assert.equal(gate(mk('short', { levels: { supports: [{ p: 96.9 }] } })).ok, true); // 1,55 ATR
  assert.equal(gate(mk('short', { levels: { supports: [{ p: 103 }], resistances: [{ p: 99 }] } })).ok, true); // поддержка выше цены и сопротивление не мешают шорту
  assert.equal(gate(near, { minLevelAtr: 1 }).ok, true); assert.equal(gate(near, { minLevelAtr: 0 }).ok, true);
  const lg = mk('long', { levels: { resistances: [{ p: 102 }], supports: [{ p: 99.5 }] } }); // сопротивление в 1 ATR
  assert.equal(entryGate(lg, 100, { now: NOW }).reason, 'level');
  assert.ok(Math.abs(levelAhead({ resistances: [{ p: 104 }, { p: 102.4 }] }, 'long', 100, 2) - 1.2) < 1e-9);
  assert.equal(levelAhead({ supports: [] }, 'short', 100, 2), null); assert.equal(levelAhead(null, 'short', 100, 2), null);
});

test('прежние правила не ослаблены: порядок отказов и пороги по умолчанию', () => {
  assert.equal(GATE_DEFAULTS.maxChaseAtr, 0.5); assert.equal(GATE_DEFAULTS.minLevelAtr, 1.5); assert.equal(GATE_DEFAULTS.structureGate, true);
  assert.equal(entryGate(mk(), 101.2, { now: NOW }).reason, 'chased');
  assert.equal(gate(mk('short', undefined, { tfs: { ...mk().tfs, '15m': { lights: { short: L('green', 'red', 'green') } } } })).reason, 'entry_red');
  assert.equal(gate(mk('short', undefined, { verdict: 'WAIT' })).reason, 'no_signal');
  assert.equal(gate(mk('short', undefined, { calcAt: NOW - 21 * 60e3 })).reason, 'stale');
});

test('снимок условий входа попадает в analysis.ctx решения', () => {
  const an = mk('short', { struct: { ok: true, reasons: [], last: { type: 'BOS', dir: -1, age: 3 }, support: 104.2, quality: 'pullback' }, adx: { adx: 31.234, pdi: 12, mdi: 30 }, levels: { supports: [{ p: 94 }] } });
  const { decision } = buildDecision(an, { name: 'XRP', price: 100, nowSec: 1000 });
  const c = decision.analysis.ctx;
  assert.deepEqual(c.lights.primary, L('green', 'green', 'green')); assert.equal(c.rsi, 40); assert.equal(c.volRatio, 1.4); assert.equal(c.atrPct, 2);
  assert.deepEqual(c.adx, { adx: 31.234, pdi: 12, mdi: 30 }); assert.equal(c.struct.ok, true); assert.equal(c.struct.quality, 'pullback'); assert.equal(c.levelAtr, 3);
  assert.equal(decision.analysis.verdict, 'SHORT'); assert.equal(decision.key, 'crypto:XRP-USDT:short:short:111');
  assert.equal(snapshotOf({}), null);
});

test('постраничная загрузка: страницы склеиваются, повторы и пустая страница останавливают, число страниц ограничено', async () => {
  const mkRows = (a, n) => Array.from({ length: n }, (_, i) => ({ t: a + i }));
  const pages = { 0: mkRows(0, 500), 500: mkRows(500, 500), 1000: mkRows(1000, 120) }, calls = [];
  const all = await pageAll(async (s) => { calls.push(s); return pages[s] || []; });
  assert.equal(all.length, 1120); assert.deepEqual(calls, [0, 500, 1000]); assert.equal(all[0].t, 0); assert.equal(all[1119].t, 1119);
  let n = 0; const loop = await pageAll(async () => { n++; return mkRows(0, 500); });
  assert.equal(loop.length, 500); assert.equal(n, 2);
  let k = 0; await pageAll(async (s) => { k++; return mkRows(s, 500); }, { maxPages: 3 }); assert.equal(k, 3);
  let paused = 0; await pageAll(async (s) => (s < 500 ? mkRows(s, 500) : mkRows(s, 10)), { pause: async () => { paused++; } }); assert.equal(paused, 1);
});
