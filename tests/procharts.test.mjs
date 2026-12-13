import assert from 'node:assert/strict';
import { viewOf, emaOverlay, barLights, paneSvg, W } from '../src/engine/procharts.js';
import { sample } from '../src/engine/lessons.js';
import { lights, PRESETS } from '../src/engine/signal.js';
const cs = sample(100, [[120,100,0.9],[40,90,1.1],[60,120,1.0],[18,112,1.0],[62,142,1.0]], 2);
// окно показа
let v = viewOf(300, 80, 0); assert.equal(v.s0, 220); assert.equal(v.end, 300); assert.equal(v.future, 26); assert.ok(Math.abs(v.step - (720-6-80)/106) < 1e-9);
v = viewOf(300, 80, 50); assert.equal(v.end, 250); assert.equal(v.future, 0); assert.ok(Math.abs(v.X(0) - (6 + 0.5*(720-86)/80)) < 1e-9);
v = viewOf(30, 400, 0); assert.equal(v.show, 30);
// панели
v = viewOf(cs.length, 90, 0);
for (const k of ['vol','rsi','macd','atr','lights']) for (const dir of ['long','short']) {
  const s = paneSvg(k, cs, v, { dir, over: 75 });
  assert.ok(s.startsWith('<svg') && s.endsWith('</svg>'), k);
  assert.ok(!/NaN|undefined|Infinity/.test(s), k + ' ' + (s.match(/.{25}(NaN|undefined|Infinity).{10}/)||[''])[0]);
}
// объём отсутствует
const nov = cs.map((c) => ({ ...c, v: undefined }));
assert.ok(paneSvg('vol', nov, v).includes('Объёма нет'));
// последняя полоса светофора совпадает с lights() из signal.js для Long и Short
for (const dir of ['long','short']) {
  const B = barLights(cs, dir, 75), L = lights(cs, dir, { ...PRESETS.crypto });
  const map = { green: 'g', yellow: 'y', red: 'r' }, last = B[B.length - 1];
  assert.equal(last.ema, map[L.ema], 'ema ' + dir); assert.equal(last.macd, map[L.macd], 'macd ' + dir); assert.equal(last.rsi, map[L.rsi], 'rsi ' + dir);
}
// и на ряде контрольных срезов
let same = 0, tot = 0;
for (let n = 120; n < cs.length; n += 7) for (const dir of ['long','short']) { const B = barLights(cs.slice(0, n), dir, 75), L = lights(cs.slice(0, n), dir, { ...PRESETS.crypto }), m = { green: 'g', yellow: 'y', red: 'r' }, l = B[B.length-1]; tot += 3; same += (l.ema===m[L.ema]) + (l.macd===m[L.macd]) + (l.rsi===m[L.rsi]); }
assert.equal(same, tot, `расхождения со signal.js: ${tot - same} из ${tot}`);
// наложение EMA на svg c data-атрибутами
const fake = `<svg viewBox="0 0 720 340" data-lo="${Math.min(...cs.map(c=>c.l))}" data-hi="${Math.max(...cs.map(c=>c.h))}" data-padt="26" data-ploth="294"><title>x</title></svg>`;
const withEma = emaOverlay(fake, cs, viewOf(cs.length, 90, 0));
assert.ok((withEma.match(/<polyline/g) || []).length === 3, 'три линии EMA');
assert.ok(withEma.endsWith('</svg>'));
assert.equal(emaOverlay('<svg></svg>', cs, v), '<svg></svg>');
console.log('OK');
