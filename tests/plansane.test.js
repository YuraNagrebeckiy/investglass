import test from 'node:test';
import assert from 'node:assert/strict';
import { planProblem } from '../src/engine/plansane.js';

test('случаи из Telegram: Юнипро и ФосАгро Short с целью ниже нуля отклоняются', () => {
  assert.match(planProblem({ dir: 'short', price: 0.966, stop: 1.737, tp: -0.9615, atr: 0.257, tf: '1d' }), /ATR 26,6 %/);
  assert.match(planProblem({ dir: 'short', price: 4706, stop: 7149.02, tp: -1401.55, atr: 814, tf: '1d' }), /ATR 17,3 %/);
  assert.match(planProblem({ dir: 'short', price: 100, stop: 110, tp: -5 }), /не больше нуля/);
});
test('обычные планы проходят: крипта 1h, акции 1d, долгосрок 7,5 ATR при ATR 2 %', () => {
  assert.equal(planProblem({ dir: 'long', price: 100, stop: 97, tp: 106, atr: 2, tf: '1h' }), null);
  assert.equal(planProblem({ dir: 'short', price: 300, stop: 318, tp: 255, atr: 6, tf: '1d' }), null);
  assert.equal(planProblem({ dir: 'short', price: 3569, stop: 3709, tp: 3288, atr: 70, tf: '1d' }), null);
});
test('неполные данные не отклоняются; неверная сторона и слишком далёкий стоп отклоняются', () => {
  assert.equal(planProblem({}), null); assert.equal(planProblem({ dir: 'long', price: 100 }), null);
  assert.match(planProblem({ dir: 'long', price: 100, stop: 101, tp: 105 }), /не с той стороны/);
  assert.match(planProblem({ dir: 'long', price: 100, stop: 55, tp: 110 }), /дальше 40,0 %/);
});
