import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { taxOn, ndfl, yearBase, taxPlan } from '../src/engine/tax.js';

const cfg = JSON.parse(readFileSync(new URL('../config/tax.json', import.meta.url), 'utf8'));
const B = cfg.securities.brackets;
test('ступени: 13 % до 2,4 млн, 15 % выше', () => {
  assert.equal(taxOn(B, 1000000), 130000); assert.equal(taxOn(B, 2400000), 312000); assert.equal(taxOn(B, 3000000), 312000 + 90000); assert.equal(taxOn(B, -5), 0);
});
test('прибыль на границе порога делится между ставками', () => {
  const r = ndfl(B, 2350000, 100000); assert.ok(Math.abs(r.tax - (50000 * 0.13 + 50000 * 0.15)) < 1e-6); assert.ok(Math.abs(r.rate - 0.14) < 1e-9);
});
test('убыток в базе сначала гасится прибылью; убыточная сделка без налога', () => {
  const r = ndfl(B, -50000, 100000); assert.ok(Math.abs(r.tax - 6500) < 1e-6); assert.equal(ndfl(B, 0, -10).tax, 0);
});
test('база за год: только закрытые сделки года, без крипты', () => {
  const rec = [
    { status: 'closed', market: 'stocks', exitTs: '2026-03-01T10:00:00Z', k: 1000 }, { status: 'closed', market: 'stocks', exitTs: '2026-04-01T10:00:00Z', k: -300 },
    { status: 'closed', market: 'stocks', exitTs: '2025-12-31T10:00:00Z', k: 9999 }, { status: 'closed', market: 'crypto', exitTs: '2026-05-01T10:00:00Z', k: 5000 }, { status: 'open', market: 'stocks', k: 7 },
  ];
  assert.equal(yearBase(rec, 2026, (r) => r.k), 700);
});
test('taxPlan: акции по ставкам, крипта и металлы только пояснение, без справочника не падает', () => {
  const now = new Date('2026-12-11T00:00:00Z'), net = (r) => r.k;
  const a = taxPlan({ market: 'stock', rewardNet: 10000, records: [{ status: 'closed', market: 'stocks', exitTs: '2026-02-01T00:00:00Z', k: 100000 }], cfg, net, now });
  assert.equal(a.kind, 'ndfl'); assert.ok(Math.abs(a.tax - 1300) < 1e-6); assert.equal(a.base, 100000); assert.equal(a.year, 2026);
  assert.equal(taxPlan({ market: 'crypto', rewardNet: 5, records: [], cfg, net, now }).kind, 'self');
  assert.equal(taxPlan({ market: 'metal', rewardNet: 5, records: [], cfg, net, now }).kind, 'self');
  assert.equal(taxPlan({ market: 'stock', rewardNet: 5, records: [], cfg: null, net, now }).kind, 'none');
  assert.ok(cfg.securities.sources.every((s) => /^https:\/\//.test(s.url)));
});
