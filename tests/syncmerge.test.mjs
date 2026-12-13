import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeKey, isCritical } from '../src/engine/syncmerge.js';

const J = JSON.stringify;
test('журнал: записи объединяются по id, закрытая запись сильнее открытой', () => {
  const server = J([{ id: 1, status: 'closed' }, { id: 2, status: 'open' }]), local = J([{ id: 1, status: 'open' }, { id: 3, status: 'open' }]);
  const r = mergeKey('ig_journal', local, server), v = JSON.parse(r.value);
  assert.equal(r.ok, true); assert.equal(v.length, 3);
  assert.equal(v.find((x) => x.id === 1).status, 'closed'); assert.ok(v.find((x) => x.id === 2) && v.find((x) => x.id === 3));
});
test('журнал: при равном статусе больше передвижений стопа сильнее', () => {
  const r = mergeKey('ig_journal', J([{ id: 1, status: 'open', moves: [1] }]), J([{ id: 1, status: 'open', moves: [1, 2] }]));
  assert.equal(JSON.parse(r.value)[0].moves.length, 2);
});
test('списки простых значений объединяются без повторов', () => {
  assert.deepEqual(JSON.parse(mergeKey('ig_alertsdel', J([1, 2]), J([2, 3])).value).sort(), [1, 2, 3]);
});
test('кабинет: версия, содержащая все операции другой, побеждает сама', () => {
  const s = J({ ops: [{ id: 'a' }, { id: 'b' }] }), l = J({ ops: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
  assert.equal(mergeKey('ig_cabinet', l, s).value, l);
  assert.equal(mergeKey('ig_cabinet', s, l).value, l);
});
test('кабинет: расходящиеся операции не сливаются, нужен выбор пользователя', () => {
  const r = mergeKey('ig_cabinet', J({ ops: [{ id: 'a' }, { id: 'x' }] }), J({ ops: [{ id: 'a' }, { id: 'y' }] }));
  assert.equal(r.ok, false);
  assert.equal(mergeKey('ig_cabinet', 'не json', J({ ops: [] })).ok, false);
});
test('прочие значения: побеждает версия этого устройства, одинаковые не меняются', () => {
  assert.equal(mergeKey('ig_horizon', 'long', 'mid').value, 'long');
  assert.deepEqual(mergeKey('ig_horizon', 'mid', 'mid'), { ok: true, value: 'mid' });
  assert.equal(isCritical('ig_cabinet') && isCritical('ig_journal') && !isCritical('ig_draw'), true);
});
