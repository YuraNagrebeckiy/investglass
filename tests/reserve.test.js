import test from 'node:test';
import assert from 'node:assert/strict';
import { slotSize } from '../src/engine/autosize.js';
import { loadCfg, toEngineCfg, getReserve, setReserve } from '../src/engine/autocfg.js';

const empty = { getItem: () => null };

test('запас по умолчанию: 5 % Мосбиржа, 10 % крипта, даже если в настройках поля нет', () => {
  const cfg = loadCfg(empty);
  delete cfg.moex.reserve; delete cfg.crypto.reserve;
  assert.equal(toEngineCfg(cfg, 'moex', 0.001).reservePct, 5);
  assert.equal(toEngineCfg(cfg, 'crypto', 0.001).reservePct, 10);
});

test('запас вычитается из свободных денег до деления на места', () => {
  const a = slotSize({ cash: 1000, total: 1000, reservePct: 10, openCount: 0, maxOpen: 5, price: 10, lot: 0, feeRate: 0 });
  assert.equal(a.ok, true);
  assert.ok(Math.abs(a.notional - 180) < 1e-6);
  assert.equal(a.reserve, 100);
});

test('без запаса сумма прежняя', () => {
  const a = slotSize({ cash: 1000, total: 1000, openCount: 0, maxOpen: 5, price: 10, lot: 0, feeRate: 0 });
  assert.ok(Math.abs(a.notional - 200) < 1e-6);
});

test('остался только запас: отказ no_budget с понятным текстом', () => {
  const r = slotSize({ cash: 100, total: 1000, reservePct: 10, openCount: 4, maxOpen: 5, price: 10, lot: 0, feeRate: 0 });
  assert.equal(r.ok, false); assert.equal(r.reason, 'no_budget'); assert.match(r.text, /запас 10 %/);
});

test('setReserve принимает 5–10 и отклоняет остальное', () => {
  assert.equal(setReserve('moex', 3), false);
  assert.equal(setReserve('moex', 12), false);
  assert.equal(setReserve('xx', 7), false);
  assert.equal(setReserve('moex', 7), true);
  assert.equal(getReserve('moex', loadCfg(empty)), 7);
  assert.equal(toEngineCfg(loadCfg(empty), 'moex', 0.001).reservePct, 7);
  setReserve('moex', 5);
});
