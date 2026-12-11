import test from 'node:test';
import assert from 'node:assert/strict';
import { atrOf, levelsFrom } from '../src/engine/sr.js';
import { ideaChart } from '../src/engine/ideachart.js';

const wave = (n = 120) => Array.from({ length: n }, (_, i) => { const b = 100 + Math.sin(i / 6) * 8; return { t: 1700000000 + i * 3600, o: b - 0.5, h: b + 1.5, l: b - 1.5, c: b + 0.5 }; });
test('уровни: поддержка ниже цены, сопротивление выше, у повторяющихся отскоков вес больше 1', () => {
  const cs = wave(), px = cs[cs.length - 1].c, L = levelsFrom(cs);
  assert.ok(L.supports.every((l) => l.p < px) && L.resistances.every((l) => l.p > px));
  assert.ok([...L.supports, ...L.resistances].length >= 1); assert.ok([...L.supports, ...L.resistances].some((l) => l.n >= 2));
  assert.deepEqual(levelsFrom([{ o: 1, h: 2, l: 1, c: 1 }]), { supports: [], resistances: [] }); assert.ok(atrOf(cs) > 0);
});
test('график идеи Long: вход, стоп, тейк, сценарий, зоны, уровни', () => {
  const cs = wave(), px = cs[cs.length - 1].c, a = atrOf(cs);
  const s = ideaChart({ candles: cs, dir: 'long', entry: px, stop: px - 2 * a, tp: px + 4 * a, sr: levelsFrom(cs), show: 80, ema: [12, 26], xlabel: (c) => String(c.t) });
  for (const w of ['Вход', 'Стоп', 'Тейк', 'сценарий идеи', 'LONG', '<polygon', '<circle']) assert.ok(s.includes(w), w);
  assert.doesNotMatch(s, /NaN|undefined|Infinity/);
});
test('Short рисуется отдельно; при прокрутке назад сценарий и зоны скрыты, уровни остаются', () => {
  const cs = wave(), px = cs[cs.length - 1].c, a = atrOf(cs);
  const sh = ideaChart({ candles: cs, dir: 'short', entry: px, stop: px + 2 * a, tp: px - 4 * a, show: 60 });
  assert.ok(sh.includes('SHORT')); assert.ok(!sh.includes('LONG'));
  const back = ideaChart({ candles: cs, dir: 'long', entry: px, stop: px - 2 * a, tp: px + 4 * a, show: 60, offset: 30 });
  assert.ok(!back.includes('сценарий идеи') && !back.includes('<circle') && back.includes('Тейк'));
  assert.ok(ideaChart({ candles: cs, dir: 'long', entry: px, stop: px - a, tp: px + a, show: 9999, offset: 9999 }).startsWith('<svg'));
  assert.equal(ideaChart({ candles: [] }), ''); assert.doesNotMatch(ideaChart({ candles: cs, dir: 'long', title: 'a"><script>' }), /<script>/);
});
