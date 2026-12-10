import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fundChecks } from '../src/engine/fund.js';

test('рост прибыли и ROE: пороги и зелёная/красная оценка', () => {
  const g = fundChecks({ profitGrowth: 17, roe: 24 }, null);
  assert.deepEqual(g.checks.map((c) => c.status), ['g', 'g']); assert.equal(g.verdict, 'g');
  const r = fundChecks({ profitGrowth: -30, roe: 4 }, null);
  assert.deepEqual(r.checks.map((c) => c.status), ['r', 'r']); assert.equal(r.verdict, 'r');
  assert.equal(fundChecks({ roe: 10 }, null).checks[0].status, 'y');
});
test('старые поля работают как раньше, пустые данные дают «нет данных»', () => {
  assert.equal(fundChecks({ ndEbitda: 1.76, revGrowth: 10 }, null).verdict, 'g');
  assert.equal(fundChecks(null, null).verdict, 'n');
});
test('файл data/fundamentals.json: структура и ссылки', () => {
  const j = JSON.parse(readFileSync(new URL('../data/fundamentals.json', import.meta.url), 'utf8'));
  assert.ok(j.updated && j.source);
  for (const [id, it] of Object.entries(j.items)) {
    assert.ok(it.period && /^\d{4}-\d{2}-\d{2}$/.test(it.published), id);
    assert.ok(it.sources.length >= 1 && it.sources.every((s) => /^https:\/\//.test(s.url)), id);
    assert.ok(['pe', 'ndEbitda', 'revGrowth', 'profitGrowth', 'roe'].some((k) => Number.isFinite(it[k])), id);
  }
});
