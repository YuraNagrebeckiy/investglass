import test from 'node:test';
import assert from 'node:assert/strict';

class Store { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.Storage = Store; globalThis.localStorage = new Store();
const { withoutDeleted } = await import('../src/alertfix.js');

test('отбрасываются только удалённые id, остальное не меняется', () => {
  const raw = JSON.stringify([{ id: 1 }, { id: 2 }, { id: 3 }]);
  assert.equal(withoutDeleted(raw, []), raw);
  assert.equal(withoutDeleted(raw, [9]), raw);
  assert.deepEqual(JSON.parse(withoutDeleted(raw, [2])), [{ id: 1 }, { id: 3 }]);
  assert.equal(withoutDeleted('не json', [1]), 'не json');
});
test('старый снимок списка не возвращает удалённое уведомление', () => {
  localStorage.setItem('ig_alerts_del', JSON.stringify([2]));
  localStorage.setItem('ig_alerts', JSON.stringify([{ id: 1 }, { id: 2 }]));
  assert.deepEqual(JSON.parse(localStorage.getItem('ig_alerts')), [{ id: 1 }]);
  localStorage.setItem('ig_other', JSON.stringify([{ id: 2 }]));
  assert.deepEqual(JSON.parse(localStorage.getItem('ig_other')), [{ id: 2 }]);
});
