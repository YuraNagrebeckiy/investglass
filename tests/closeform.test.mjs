import test from 'node:test';
import assert from 'node:assert/strict';
import { checkExit, exitChoices } from '../src/closecheck.js';

const rec = { price: 1329.14, stop: 1308.693, tp: 1364.922, dir: 'long' };
test('цена выхода равна входу и заметка про плюс: два предупреждения', () => {
  const r = checkExit(rec, 1329.14, 'Сработал тейк есть плюс');
  assert.equal(r.error, null); assert.equal(r.warns.length, 2);
});
test('выход по тейку без предупреждений', () => { assert.equal(checkExit(rec, 1364.922, 'тейк').warns.length, 0); });
test('short: прибыль при цене ниже входа, заметка про стоп даёт предупреждение', () => {
  const s = { price: 100, stop: 105, tp: 90, dir: 'short' };
  assert.equal(checkExit(s, 90, 'взял тейк').warns.length, 0);
  assert.equal(checkExit(s, 90, 'выбило по стопу').warns.length, 1);
});
test('пустая цена даёт ошибку', () => { assert.ok(checkExit(rec, '', '').error); });
test('варианты выхода: тейк, стоп, рынок, своя', () => {
  assert.deepEqual(exitChoices(rec, 1330).map((c) => c.id), ['tp', 'stop', 'mkt', 'own']);
  assert.deepEqual(exitChoices(rec, null).map((c) => c.id), ['tp', 'stop', 'own']);
});
test('journal.fixExit исправляет цену и пересчитывает R, время закрытия остаётся', async () => {
  const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  const j = await import('../src/journal.js');
  const a = j.add({ market: 'stocks', symbol: 'AMNY', dir: 'long', price: 1329.14, stop: 1308.693, tp: 1364.922, qty: 7 });
  j.close(a.id, 1329.14, 'x', null);
  const ts = j.all()[0].exitTs;
  assert.equal(j.fixExit(a.id, 1364.922, 'тейк'), true);
  const r = j.all()[0];
  assert.equal(r.exit, 1364.922); assert.equal(r.exitTs, ts); assert.ok(r.pnlR > 1.7 && r.pnlR < 1.8); assert.ok(r.exitFixedTs);
  assert.equal(j.fixExit(a.id, 0, ''), false);
});
