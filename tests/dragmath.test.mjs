import test from 'node:test';
import assert from 'node:assert/strict';
import { geoFrom, yOf, priceAt, svgY, nearest } from '../src/engine/dragmath.js';
import { ideaChart } from '../src/engine/ideachart.js';

const g = { lo: 90, hi: 110, padT: 26, plotH: 300, h: 340 };

test('цена и координата переводятся друг в друга и ограничены видимой областью', () => {
  assert.equal(yOf(g, 110), 26); assert.equal(yOf(g, 90), 326); assert.equal(yOf(g, 100), 176);
  assert.ok(Math.abs(priceAt(g, yOf(g, 103.5)) - 103.5) < 1e-9);
  assert.equal(priceAt(g, -50), 110); assert.equal(priceAt(g, 900), 90);
  assert.equal(svgY({ top: 100, height: 170 }, g, 185), 170);
});

test('ближайший уровень в пределах радиуса', () => {
  assert.equal(nearest(g, yOf(g, 96) + 5, { stop: 96, tp: 108 }), 'stop');
  assert.equal(nearest(g, yOf(g, 108) - 3, { stop: 96, tp: 108 }), 'tp');
  assert.equal(nearest(g, yOf(g, 102), { stop: 96, tp: 108 }), null);
});

test('график идеи отдаёт параметры для перетаскивания и рисует рекомендацию рядом с вашими уровнями', () => {
  const cs = Array.from({ length: 60 }, (_, i) => ({ t: i, o: 100 + i * 0.1, h: 101 + i * 0.1, l: 99 + i * 0.1, c: 100.3 + i * 0.1 }));
  const o = { candles: cs, dir: 'long', entry: 105, stop: 101, tp: 112, show: 60, offset: 0, layers: { entry: true, stop: true, tp: true, sr: false, ema: false, swings: false, bos: false, ob: false, fvg: false } };
  const svg = ideaChart(o), m = (k) => new RegExp(`data-${k}="([^"]+)"`).exec(svg);
  const ds = Object.fromEntries(['lo', 'hi', 'padt', 'ploth', 'w', 'h', 'xr', 'entry', 'stop', 'tp', 'dir'].map((k) => [k, m(k) && m(k)[1]]));
  const geo = geoFrom(ds); assert.ok(geo); assert.equal(geo.stop, 101); assert.equal(geo.dir, 'long'); assert.ok(geo.hi > geo.lo);
  assert.ok(!/Рек\. стоп/.test(svg));
  const withReco = ideaChart({ ...o, stop: 99, reco: { stop: 101, tp: 112 } });
  assert.match(withReco, /Рек\. стоп/); assert.ok(!/Рек\. тейк/.test(withReco));
  assert.equal(geoFrom({}), null);
});
