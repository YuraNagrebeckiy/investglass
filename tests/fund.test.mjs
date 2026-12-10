import test from 'node:test';
import assert from 'node:assert/strict';
import { divStats, fundChecks } from '../src/engine/fund.js';

const now = Date.parse('2026-12-10T12:00:00Z');
const rows = [
  { registryclosedate: '2026-07-18', value: 17, currencyid: 'RUB' },
  { registryclosedate: '2025-07-18', value: 34.84, currencyid: 'RUB' },
  { registryclosedate: '2026-12-30', value: 5, currencyid: 'RUB' },
  { registryclosedate: '2020-07-01', value: 10, currencyid: 'RUB' },
];
test('divStats: доходность за 12 месяцев, ближайшая отсечка, число лет', () => {
  const d = divStats(rows, 200, now);
  assert.equal(d.ttm, 17); assert.equal(Math.round(d.yieldPct * 10) / 10, 8.5);
  assert.equal(new Date(d.next.t).toISOString().slice(0, 10), '2026-12-30'); assert.equal(d.years, 2); assert.equal(d.count, 3);
});
test('divStats: нет дивидендов даёт доходность 0, пустой список не падает', () => {
  assert.equal(divStats([], 100, now).yieldPct, 0); assert.equal(divStats(null, 0, now).yieldPct, null);
});
test('fundChecks: сильная картина даёт зелёный итог', () => {
  const r = fundChecks({ pe: 4, peMedian: 6, ndEbitda: 0.5, revGrowth: 12 }, { yieldPct: 9 });
  assert.equal(r.verdict, 'g'); assert.equal(r.checks.length, 4);
});
test('fundChecks: убыток и долг дают красный итог', () => {
  const r = fundChecks({ pe: -3, ndEbitda: 5, revGrowth: -10 }, { yieldPct: 0 });
  assert.equal(r.verdict, 'r');
});
test('fundChecks: без данных итог n, смешанные показатели жёлтый', () => {
  assert.equal(fundChecks(null, null).verdict, 'n');
  assert.equal(fundChecks({ pe: 7, peMedian: 7, ndEbitda: 2.5 }, { yieldPct: 5 }).verdict, 'y');
});
