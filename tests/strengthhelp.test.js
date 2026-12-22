import test from 'node:test';
import assert from 'node:assert/strict';
import { strengthLevels, passing, effectText } from '../src/engine/strengthhelp.js';
import { entryGate } from '../src/engine/entrygate.js';

const an = (strength, verdict = 'LONG') => ({ verdict, strength, calcAt: 1000, quality: { status: 'ok' }, plan: { atr: 1, entry: 10 }, spec: { roles: {} } });

test('у сигнала, прошедшего правила входа, возможны только четыре значения силы', () => {
  assert.deepEqual(strengthLevels().map((l) => l.strength), [79, 86, 93, 100]);
  assert.deepEqual(strengthLevels().map((l) => l.greens), [0, 1, 2, 3]);
});

test('порог до 79 ничего не отсекает, дальше отсекает по числу зелёных на подтверждении', () => {
  assert.equal(passing(0).length, 4); assert.equal(passing(55).length, 4); assert.equal(passing(79).length, 4);
  assert.deepEqual(passing(80).map((l) => l.strength), [86, 93, 100]);
  assert.deepEqual(passing(87).map((l) => l.strength), [93, 100]);
  assert.deepEqual(passing(94).map((l) => l.strength), [100]);
});

test('текст подсказки по порогу', () => {
  assert.match(effectText(55), /ничего не отсекает/);
  assert.match(effectText(90), /93, 100/);
  assert.match(effectText(100), /3 зелёных/);
  assert.match(effectText(150), /от 0 до 100/);
});

test('проверка входа совпадает с подсказкой: сила на пороге проходит, на единицу ниже порога отказ weak', () => {
  for (const { strength } of strengthLevels()) {
    assert.equal(entryGate(an(strength), 10, { minStrength: strength, now: 1000 }).ok, true);
    const r = entryGate(an(strength), 10, { minStrength: strength + 1, now: 1000 });
    assert.equal(r.ok, false); assert.equal(r.reason, 'weak');
  }
});

test('«только сильные» отклоняет обычный сигнал независимо от порога силы', () => {
  const r = entryGate(an(93), 10, { strongOnly: true, minStrength: 0, now: 1000 });
  assert.equal(r.reason, 'not_strong');
  assert.equal(entryGate(an(100, 'STRONG_LONG'), 10, { strongOnly: true, now: 1000 }).ok, true);
});
