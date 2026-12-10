import test from 'node:test';
import assert from 'node:assert/strict';
import { ema, rsi, macd, candleChart, EXAMPLES, exampleCandles, exampleChart } from '../src/engine/svgchart.js';
import { detect } from './_detect.mjs';

test('EMA и RSI: постоянный ряд, рост, пустые значения в начале', () => {
  assert.equal(ema([5, 5, 5, 5], 3)[3], 5); assert.equal(ema([1, 2], 3)[1], null);
  assert.equal(rsi(new Array(30).fill(10))[29], 50); assert.equal(rsi(Array.from({ length: 30 }, (_, i) => i))[29], 100);
  const m = macd(Array.from({ length: 60 }, (_, i) => 100 + i)); assert.ok(m.line[59] > 0 && m.hist.length === 60);
});
test('каждый учебный пример распознаётся тем же детектором, что и в приложении', () => {
  const bad = [];
  for (const name of Object.keys(EXAMPLES)) {
    const x = exampleCandles(name), found = detect(x.candles, x.i1).map((d) => d.name);
    if (!found.includes(name)) bad.push(`${name}: найдено ${found.join(', ') || 'ничего'}`);
  }
  assert.deepEqual(bad, []);
  assert.equal(Object.keys(EXAMPLES).length, 20);
});
test('график: свечи, уровни, подсветка, панели; пустой вход не падает', () => {
  const cs = Array.from({ length: 60 }, (_, i) => { const b = 100 + Math.sin(i / 4) * 5; return { t: 1700000000 + i * 3600, o: b, h: b + 2, l: b - 2, c: b + (i % 2 ? 1 : -1) }; });
  const s = candleChart({ candles: cs, show: 40, ema: [12, 26], levels: [{ v: 98, label: 'Стоп', color: '#f85149' }, { v: 108, label: 'Цель', color: '#2ea043' }], marks: [{ i0: 55, i1: 59, label: 'Молот' }], rsi: true, macd: true, xlabel: (c) => String(c.t) });
  assert.match(s, /^<svg /); assert.equal((s.match(/<rect /g) || []).length > 40, true); assert.match(s, /Стоп 98\.00/); assert.match(s, /Молот/); assert.match(s, /RSI 14/); assert.match(s, /MACD/);
  assert.equal(candleChart({ candles: [] }), ''); assert.equal(exampleChart('нет такой'), ''); assert.match(exampleChart('Молот'), /<svg /);
  assert.doesNotMatch(s, /NaN|undefined|Infinity/);
  assert.doesNotMatch(candleChart({ candles: cs, title: 'a"><script>' }), /<script>/);
});
