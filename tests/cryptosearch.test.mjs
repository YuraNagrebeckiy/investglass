import test from 'node:test';
import assert from 'node:assert/strict';
import { TOP_SIZES, normTop, normQuery, searchCoins } from '../src/engine/cryptosearch.js';

const L = ['BTC', 'ETH', 'SOL', 'WBTC', 'BTCB', 'DOGE', 'PEPE', 'ETHFI'].map((n) => ({ id: n + '-USDT', name: n }));

test('размеры списка: 600 разрешён, неверное значение даёт 100', () => {
  assert.deepEqual(TOP_SIZES, [50, 100, 300, 600]);
  assert.equal(normTop(600), 600);
  assert.equal(normTop('300'), 300);
  assert.equal(normTop(500), 100);
  assert.equal(normTop(null), 100);
});

test('запрос очищается от пар и регистра', () => {
  assert.equal(normQuery(' btc-usdt '), 'BTC');
  assert.equal(normQuery('eth/usdt'), 'ETH');
  assert.equal(normQuery(null), '');
});

test('точный тикер выше, затем начало, затем вхождение', () => {
  const r = searchCoins(L, 'btc');
  assert.deepEqual(r.map((x) => x.name), ['BTC', 'BTCB', 'WBTC']);
  assert.equal(r[0].rank, 1);
  assert.equal(r[2].rank, 4);
});

test('пустой запрос и неверный список дают пустой результат', () => {
  assert.deepEqual(searchCoins(L, '  '), []);
  assert.deepEqual(searchCoins(null, 'btc'), []);
  assert.deepEqual(searchCoins(L, 'zzzz'), []);
});

test('лимит и не изменяет исходный список', () => {
  const copy = JSON.stringify(L);
  assert.equal(searchCoins(L, 'e', 2).length, 2);
  assert.equal(JSON.stringify(L), copy);
});
