import test from 'node:test';
import assert from 'node:assert/strict';
import { LAYER_DEFS, defaultLayers, getLayers, saveLayers, buildLayers, layersFor } from '../src/engine/layers.js';
import { ideaChart } from '../src/engine/ideachart.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const wave = (n = 220) => Array.from({ length: n }, (_, i) => { const mid = 100 + i * 0.12 + 6 * Math.sin(i / 5), o = mid - 0.5, c = mid + 0.5; return { t: 1700000000 + i * 3600, o, h: Math.max(o, c) + 0.8, l: Math.min(o, c) - 0.8, c }; });
const base = { dir: 'long', entry: 130, stop: 124, tp: 142, sr: { supports: [{ p: 120 }], resistances: [{ p: 140 }] }, show: 120, offset: 0, ema: [12, 26], xlabel: () => 'x' };
const none = Object.fromEntries(LAYER_DEFS.map((d) => [d.id, false]));

test('слои: значения по умолчанию, сохранение и порча хранилища', () => {
  const d = defaultLayers();
  assert.equal(d.entry, true); assert.equal(d.stop, true); assert.equal(d.tp, true); assert.equal(d.swings, false); assert.equal(d.ob, false);
  const st = mem();
  assert.deepEqual(getLayers(st), d);
  saveLayers({ ...d, swings: true, stop: false }, st);
  const g = getLayers(st);
  assert.equal(g.swings, true); assert.equal(g.stop, false); assert.equal(g.tp, true);
  st.setItem('ig_chart_layers', '{broken'); assert.deepEqual(getLayers(st), d);
  assert.equal(LAYER_DEFS.every((x) => x.look && x.what && x.name && x.color), true);
});

test('структурные слои находят свинги и пробои на волне, на коротком ряде пусто', () => {
  const s = buildLayers(wave());
  assert.ok(s.swings.length > 5); assert.ok(s.events.length >= 1);
  assert.ok(s.swings.every((x) => x.i >= 0 && x.i < 220));
  const e = buildLayers(wave(10)); assert.equal(e.swings.length, 0); assert.equal(e.events.length, 0);
  assert.equal(layersFor(wave()), layersFor(wave()));
});

test('график: каждый слой рисуется только когда включён', () => {
  const cs = wave();
  const svg = (layers) => ideaChart({ ...base, candles: cs, layers: { ...none, ...layers } });
  const bare = svg({});
  assert.ok(!/Вход|Стоп 124|Тейк 142|сценарий|polyline|BOS|CHoCH|OB |FVG /.test(bare.replace(/aria-label="[^"]*"/, '')));
  assert.match(svg({ entry: true }), /Вход/);
  assert.match(svg({ stop: true }), /Стоп 124/); assert.ok(!/Тейк 142/.test(svg({ stop: true })));
  assert.match(svg({ tp: true }), /Тейк 142/); assert.match(svg({ tp: true }), /сценарий идеи/);
  assert.match(svg({ ema: true }), /polyline/); assert.ok(!/polyline/.test(svg({ sr: true })));
  assert.match(svg({ sr: true }), /П1 120/);
  const sw = svg({ swings: true }), plain = svg({});
  assert.ok((sw.match(/<polygon/g) || []).length > (plain.match(/<polygon/g) || []).length);
  const bos = svg({ bos: true }); assert.match(bos, /BOS|CHoCH/);
  const lay = buildLayers(cs);
  if (lay.obs.length) assert.match(svg({ ob: true }), /OB [▲▼]/);
  if (lay.fvgs.length) assert.match(svg({ fvg: true }), /FVG [▲▼]/);
});

test('график со свежим выбором из хранилища и готовой структурой', () => {
  const cs = wave();
  const s = { swings: [{ i: 150, type: 'H', price: 115 }, { i: 160, type: 'L', price: 110 }], events: [{ i: 170, dir: -1, type: 'CHOCH', level: 110, swingIdx: 160 }], obs: [{ dir: 1, i: 140, lo: 112, hi: 114, from: 150, type: 'BOS', state: 'tested' }], fvgs: [{ dir: -1, i: 180, lo: 111, hi: 113, state: 'partial' }] };
  const svg = ideaChart({ ...base, candles: cs, layers: { ...none, swings: true, bos: true, ob: true, fvg: true }, struct: s });
  assert.match(svg, /CHoCH/); assert.match(svg, /OB ▲/); assert.match(svg, /FVG ▼/); assert.match(svg, /stroke-dasharray="4 3"/);
});
