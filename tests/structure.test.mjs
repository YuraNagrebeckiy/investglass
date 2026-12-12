import test from 'node:test';
import assert from 'node:assert/strict';
import { swings, structure, orderBlocks, fairValueGaps, structureCheck } from '../src/engine/structure.js';
import { atr } from '../src/engine/indicators.js';

const mk = (closes, w = 0.5) => closes.map((c, i) => ({ t: i, o: i ? closes[i - 1] : c, h: c + w, l: c - w, c, v: 100 }));
const path = (pts) => { const out = [pts[0]]; for (let k = 1; k < pts.length; k++) { const [a, b] = [pts[k - 1], pts[k]], steps = Math.max(1, Math.round(Math.abs(b - a))); for (let s = 1; s <= steps; s++) out.push(a + ((b - a) * s) / steps); } return out; };
const up = mk(path([100, 110, 105, 118, 112, 126, 120, 134]));
const flatPad = (cs, n = 30) => [...mk(Array.from({ length: n }, (_, i) => 100 + Math.sin(i / 3))), ...cs.map((c, i) => ({ ...c, t: n + i }))];

test('свинги подтверждаются только через len свечей и не перерисовываются', () => {
  const cs = mk([1, 2, 3, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3]);
  const sw = swings(cs, 2);
  assert.ok(sw.some((s) => s.type === 'H' && s.i === 3));
  assert.ok(sw.every((s) => s.conf === s.i + 2));
  assert.ok(!swings(cs.slice(0, 5), 2).some((s) => s.i === 3), 'вершина на предпоследних свечах ещё не подтверждена');
});

test('BOS по тренду и CHoCH при первом пробое против тренда', () => {
  const r = structure(up, 2);
  assert.equal(r.trend, 1);
  assert.ok(r.events.length >= 2 && r.events.every((e) => e.dir === 1));
  assert.equal(r.events[0].type, 'BOS');
  const down = mk(path([100, 110, 105, 118, 112, 126, 120, 108, 100, 90]));
  const r2 = structure(down, 2), last = r2.events[r2.events.length - 1];
  assert.equal(last.dir, -1); assert.equal(last.type, 'CHOCH'); assert.equal(r2.trend, -1);
});

test('order block: бычья зона по минимуму ноги, состояния fresh и broken', () => {
  const cs = mk(path([100, 110, 105, 118, 112, 126]));
  const A = atr(cs.map((x) => x.h), cs.map((x) => x.l), cs.map((x) => x.c), 14);
  const A2 = A.map(() => 4), st = structure(cs, 2), obs = orderBlocks(cs, st.events, A2, 1.5);
  assert.ok(obs.length >= 1 && obs.every((z) => z.dir === 1 && z.lo < z.hi));
  assert.equal(obs[0].state === 'fresh' || obs[0].state === 'tested', true);
  const crash = [...cs, ...mk([90, 80], 0.5).map((x, i) => ({ ...x, t: 100 + i }))];
  const st2 = structure(crash, 2), obs2 = orderBlocks(crash, st2.events, crash.map(() => 4), 1.5);
  assert.ok(obs2.some((z) => z.dir === 1 && z.state === 'broken'));
});

test('fair value gap: разрыв из трёх свечей, фильтр по ATR и заполнение', () => {
  const cs = [{ h: 10, l: 9, c: 9.5, o: 9.2 }, { h: 14, l: 10, c: 13.5, o: 10 }, { h: 16, l: 12, c: 15, o: 13.5 }, { h: 17, l: 14, c: 16, o: 15 }].map((x, i) => ({ ...x, t: i }));
  const A = cs.map(() => 2);
  const g = fairValueGaps(cs, A, 0.3);
  assert.equal(g.length, 1); assert.deepEqual([g[0].dir, g[0].lo, g[0].hi, g[0].state], [1, 10, 12, 'open']);
  assert.equal(fairValueGaps(cs, cs.map(() => 20), 0.3).length, 0);
  const filled = [...cs, { h: 15, l: 9.5, c: 10, o: 15, t: 4 }];
  assert.equal(fairValueGaps(filled, filled.map(() => 2), 0.3)[0].state, 'filled');
});

test('structureCheck: мало свечей не блокирует, восходящая структура пропускает Long и не пропускает Short', () => {
  assert.equal(structureCheck(mk([1, 2, 3]), 'long').ok, null);
  const cs = flatPad(up);
  const L = structureCheck(cs, 'long', { len: 2 }), S = structureCheck(cs, 'short', { len: 2 });
  assert.equal(L.last.dir, 1); assert.ok(S.ok === false && S.reasons.length >= 1);
  assert.ok(L.ok === true || L.reasons.every((x) => /order block|за последним/.test(x)));
});

test('структура против сделки, свежая противоположная зона на пути отсекают сделку', () => {
  const dn = flatPad(mk(path([100, 90, 95, 82, 88, 74, 80, 66])));
  const r = structureCheck(dn, 'long', { len: 2 });
  assert.equal(r.ok, false); assert.match(r.reasons[0], /против сделки/);
  assert.equal(structureCheck(dn, 'short', { len: 2 }).last.dir, -1);
});
