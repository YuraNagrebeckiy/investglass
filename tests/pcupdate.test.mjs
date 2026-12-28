import test from 'node:test';
import assert from 'node:assert/strict';
import { pcBase, describeUpdate, applySummary, PC_DEFAULT } from '../src/engine/pcupdate.js';

const store = (v) => ({ getItem: () => v });

test('адрес ПК-сервера: по умолчанию локальный, свой адрес принимается только корректный', () => {
  assert.equal(pcBase(store(null)), PC_DEFAULT);
  assert.equal(pcBase(store('http://127.0.0.1:3200/')), 'http://127.0.0.1:3200');
  assert.equal(pcBase(store('javascript:alert(1)')), PC_DEFAULT);
  assert.equal(pcBase(store('http://a b')), PC_DEFAULT);
  assert.equal(pcBase({ getItem() { throw new Error('нет доступа'); } }), PC_DEFAULT);
  assert.equal(pcBase(undefined), PC_DEFAULT);
});

test('окно обновления: версия, список изменений, важное и перезапуск', () => {
  const d = describeUpdate({ version: '0.1.0', next: '0.2.0', behind: 2, changes: ['A', 'важно: B'], webChanges: ['C'], more: 3, webMore: 1, important: true });
  assert.equal(d.version, '0.1.0 → 0.2.0'); assert.deepEqual(d.lines, ['A', 'важно: B', 'C']); assert.equal(d.extra, 4);
  assert.equal(d.important, true); assert.equal(d.needsRestart, true); assert.match(d.title, /Важное/);
  const e = describeUpdate({ version: '0.1.0', webChanges: ['C'] });
  assert.equal(e.version, '0.1.0'); assert.equal(e.important, false); assert.equal(e.needsRestart, false); assert.match(e.title, /Доступно/);
  assert.deepEqual(describeUpdate(null).lines, []);
});

test('итог установки: перезапуск, ручной перезапуск, веб-копия и примечания', () => {
  assert.match(applySummary({ restarting: true, codeUpdated: true }), /перезапускается/);
  assert.match(applySummary({ codeUpdated: true }), /Перезапустите/);
  assert.match(applySummary({ webUpdated: true }), /веб-версии на ПК обновлены/);
  assert.match(applySummary({ webNote: 'не на ветке main' }), /не на ветке main/);
  assert.match(applySummary(null), /изменений кода не было/);
});
