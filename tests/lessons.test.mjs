import assert from 'node:assert/strict';
import { lesson, LESSON_FN, LESSONS_BY_BLOCK, LESSON_TITLE, _internals as I, emaLight, macdLight, rsiLight } from '../src/engine/lessons.js';
const keys = Object.keys(LESSON_FN);
assert.equal(keys.length, 9);
for (const k of keys) {
  const l = lesson(k);
  assert.ok(l && l.svg && l.caption, 'урок ' + k);
  assert.ok(!/NaN|undefined|Infinity/.test(l.svg), 'в SVG урока ' + k + ' есть недопустимое значение: ' + (l.svg.match(/.{20}(NaN|undefined|Infinity).{20}/) || [''])[0]);
  assert.ok(l.svg.startsWith('<svg') && l.svg.endsWith('</svg>'));
  assert.ok(LESSON_TITLE[k]);
}
for (const arr of Object.values(LESSONS_BY_BLOCK)) arr.forEach((k) => assert.ok(LESSON_FN[k]));
// структура: нужные события есть
const S = I.structData();
assert.ok(S.st.events.some((e) => e.type === 'CHOCH' && e.dir === 1));
assert.ok(S.obs.some((o) => o.dir === 1 && o.state !== 'broken'));
assert.ok(S.fvgs.some((g) => g.dir === 1 && g.state !== 'filled'));
// правила цвета совпадают с signal.js
assert.equal(emaLight(110, 105, 100, 95), 'g'); assert.equal(emaLight(102, 105, 100, 95), 'y'); assert.equal(emaLight(90, 105, 100, 95), 'r');
assert.equal(macdLight(1, 0.5), 'g'); assert.equal(macdLight(0.4, 0.5), 'y'); assert.equal(macdLight(-1, -2), 'r');
assert.equal(rsiLight(50), 'g'); assert.equal(rsiLight(68), 'y'); assert.equal(rsiLight(42), 'y'); assert.equal(rsiLight(80), 'r'); assert.equal(rsiLight(30), 'r');
// детерминированность
assert.equal(lesson('ema').svg, lesson('ema').svg);
console.log('sizes', keys.map((k) => k + ':' + lesson(k).svg.length).join(' '));
console.log('OK');
