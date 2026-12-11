import test from 'node:test';
import assert from 'node:assert/strict';
import { gateResults } from '../src/engine/gate.js';

const res = [{ id: 'A', market: 'crypto' }, { id: 'B', market: 'stock' }, { id: 'C', market: 'fund' }, { id: 'D', market: 'metal' }];
const q = (c, s, f) => ({ sources: { crypto: { status: c, ageHours: 30 }, stocks: { status: s, ageHours: 70 }, funds: { status: f, ageHours: 5 } } });
test('красная копия скрывает сигналы только там, где копия использовалась', () => {
  const g = gateResults(res, q('red', 'red', 'green'), { cryptoCopy: true, moexCopy: true });
  assert.deepEqual(g.results.map((r) => r.id), ['C', 'D']); assert.equal(g.notes.length, 2);
  const live = gateResults(res, q('red', 'red', 'red'), {});
  assert.equal(live.results.length, 4); assert.equal(live.notes.length, 0);
  const onlyCrypto = gateResults(res, q('red', 'red', 'red'), { cryptoCopy: true });
  assert.deepEqual(onlyCrypto.results.map((r) => r.id), ['B', 'C', 'D']);
});
test('жёлтая копия оставляет сигналы с пометкой, неизвестный возраст тоже с пометкой', () => {
  const y = gateResults(res, q('yellow', 'green', 'green'), { cryptoCopy: true, moexCopy: true });
  assert.equal(y.results.length, 4); assert.equal(y.notes.length, 1); assert.match(y.notes[0], /предварительный/);
  const n = gateResults(res, null, { cryptoCopy: true });
  assert.equal(n.results.length, 4); assert.equal(n.notes.length, 1); assert.match(n.notes[0], /неизвестен/);
  assert.deepEqual(gateResults(null, null, {}), { results: [], notes: [] });
});
