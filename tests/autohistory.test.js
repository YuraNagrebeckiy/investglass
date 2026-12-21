import test from 'node:test';
import assert from 'node:assert/strict';
import { diffCfg, gapText, archivePositions, accSummary } from '../src/engine/autohistory.js';
import { summarize } from '../src/engine/autoview.js';

const base = { crypto: { on: true, budget: 2000, min: 10, max: 0, risk: 1, maxOpen: 5, brokerId: '' }, moex: { on: true, budget: 100000, min: 1000, max: 0, risk: 1, maxOpen: 5, brokerId: 'vtb' }, allowLong: true, allowShort: true, strongOnly: false, minStrength: 0 };
const clone = (x) => JSON.parse(JSON.stringify(x));

test('изменения настроек: по рынкам и общие, пустое значение показывается тире', () => {
  const n = clone(base); n.crypto.risk = 2; n.moex.budget = 150000; n.allowShort = false; n.crypto.brokerId = 'okx';
  const d = diffCfg(base, n);
  assert.deepEqual(d.map((x) => x.cls), ['crypto', 'crypto', 'moex', null]);
  assert.equal(d[0].text, 'Крипта: риск на сделку, % 1 → 2'); assert.equal(d[1].text, 'Крипта: брокер — → okx');
  assert.equal(d[2].text, 'Мосбиржа: выделено 100000 → 150000'); assert.equal(d[3].text, 'Short да → нет');
  assert.deepEqual(diffCfg(base, clone(base)), []);
});
test('перерыв страницы пишется человеческим языком', () => {
  assert.equal(gapText(20e3), 'менее минуты'); assert.equal(gapText(5 * 60e3), '5 мин'); assert.equal(gapText(125 * 60e3), '2 ч 5 мин');
  assert.equal(gapText(26 * 3600e3), '1 дн 2 ч'); assert.equal(gapText(3 * 3600e3), '3 ч');
});
test('архив: закрытые помечаются, открытые и уже архивные не трогаются; итоги нового счёта их не учитывают', () => {
  const ps = [{ id: 'a', status: 'closed', net: 50, feeIn: 1, qty: 1, entry: 10 }, { id: 'b', status: 'open', qty: 2, entry: 10, feeIn: 1 }, { id: 'c', status: 'closed', archived: true, net: 7 }];
  const ar = archivePositions(ps);
  assert.deepEqual(ar.map((p) => p.id), ['a']); assert.equal(ar[0].archived, true); assert.equal(ps[0].archived, undefined);
  const acc = { budget: 1000, cash: 979, realized: 0, fees: 1 };
  const s = summarize(acc, [{ ...ps[0], archived: true }, ps[1], ps[2]]);
  assert.equal(s.n, 0); assert.equal(s.realized, 0); assert.equal(s.open.length, 1); assert.equal(s.ok, true);
});
test('сводка старого счёта для журнала', () => {
  assert.equal(accSummary({ budget: 1000, cash: 1050.5, realized: 50.5, fees: 3 }, 'USDT'), 'выделено 1000 USDT, свободно 1050,5, результат 50,5, комиссии 3');
  assert.equal(accSummary(null), 'счёта не было');
});
