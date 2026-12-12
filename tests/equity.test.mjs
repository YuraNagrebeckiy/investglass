import test from 'node:test';
import assert from 'node:assert/strict';
import { addPoint, slice, stats, chartModel, due, AUTO_MS, MAX_PTS } from '../src/engine/equity.js';

test('точка не чаще раза в 20 секунд: внутри окна заменяется последняя; новая стартовая операция обнуляет историю', () => {
  let h = addPoint(null, 1000, 100000, 100000, 's1');
  h = addPoint(h, 5000, 100500, 100000, 's1');
  assert.deepEqual(h.pts, [[1000, 100500, 100000]]);
  h = addPoint(h, 30000, 101000, 100000, 's1');
  assert.equal(h.pts.length, 2);
  h = addPoint(h, 60000, 90000, 90000, 's2');
  assert.deepEqual(h, { start: 's2', pts: [[60000, 90000, 90000]] });
});

test('история ужимается до предела, начало и конец сохраняются', () => {
  let h = null;
  for (let i = 0; i < MAX_PTS * 3; i++) h = addPoint(h, i * 30000, 1000 + i, 1000, 's');
  assert.ok(h.pts.length <= MAX_PTS); assert.equal(h.pts[0][0], 0); assert.equal(h.pts[h.pts.length - 1][0], (MAX_PTS * 3 - 1) * 30000);
});

test('период, итоги и координаты диаграммы', () => {
  const pts = [[0, 100, 100], [3600e3, 110, 100], [7200e3, 105, 100]];
  assert.equal(slice(pts, '1h', 7200e3).length, 2); assert.equal(slice(pts, 'all', 7200e3).length, 3);
  assert.deepEqual(stats(pts), { first: 100, last: 105, min: 100, max: 110, change: 5, pct: 5 });
  const m = chartModel(pts);
  assert.ok(m.total.startsWith('M28.0,') && m.external.includes('L')); assert.equal(m.lo, 100); assert.equal(m.hi, 110);
  assert.equal(chartModel([pts[0]]), null);
});

test('плановая точка: пора, если истории нет или прошло 30 минут', () => {
  assert.equal(AUTO_MS, 1800000);
  assert.ok(due(null, 5)); assert.ok(due({ pts: [] }, 5));
  const h = { pts: [[0, 1, 1]] };
  assert.ok(!due(h, 1799000)); assert.ok(due(h, 1800000));
});
