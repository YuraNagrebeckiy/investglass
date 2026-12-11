import test from 'node:test';
import assert from 'node:assert/strict';
import { checkMarket, checkRows, RULES } from '../scripts/validate_data.mjs';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const rows = (n) => Array.from({ length: n }, (_, i) => [1700000000 + i * 3600, 10, 11, 9, 10.5, 100]);
const market = (n, o = {}) => ({ ok: true, kind: 'crypto', updated: '2026-12-11T10:00:00Z', list: Array.from({ length: n }, (_, i) => ({ id: 'A' + i })), candles: Object.fromEntries(Array.from({ length: n }, (_, i) => ['A' + i + '|1d', rows(30)])), ...o });
test('хорошая копия: зелёная, свежая; старше порога: жёлтая и красная', () => {
  assert.equal(checkMarket(market(20), 'crypto', NOW).status, 'green');
  assert.equal(checkMarket(market(20, { updated: '2026-12-11T00:00:00Z' }), 'crypto', NOW).status, 'yellow');
  assert.equal(checkMarket(market(20, { updated: '2026-12-09T00:00:00Z' }), 'crypto', NOW).status, 'red');
});
test('повреждённые копии признаются недопустимыми', () => {
  assert.equal(checkMarket(null, 'crypto', NOW).status, 'invalid');
  assert.equal(checkMarket({ list: [] }, 'crypto', NOW).status, 'invalid');
  assert.equal(checkMarket(market(RULES.crypto.min - 1), 'crypto', NOW).status, 'invalid');
  assert.equal(checkMarket(market(20, { updated: 'не дата' }), 'crypto', NOW).status, 'invalid');
  const broken = market(20); broken.candles['A0|1d'] = rows(30).map((r, i) => (i < 5 ? [r[0], r[1], 5, r[3], r[4], r[5]] : r));
  assert.equal(checkMarket(broken, 'crypto', NOW).status, 'green');
  for (let i = 0; i < 20; i++) broken.candles['A' + i + '|1d'] = rows(30).map((r) => [r[0], r[1], 5, r[3], r[4], r[5]]);
  assert.equal(checkMarket(broken, 'crypto', NOW).status, 'invalid');
});
test('порядок и дубликаты времени считаются ошибками свечей', () => {
  assert.equal(checkRows(rows(10)).bad, 0);
  const d = rows(10); d[5][0] = d[4][0]; assert.equal(checkRows(d).bad, 1);
  const z = rows(5); z[2][1] = 0; assert.equal(checkRows(z).bad, 1);
});
