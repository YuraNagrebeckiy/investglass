import test from 'node:test';
import assert from 'node:assert/strict';
import { slotSize, markPnl, totals } from '../src/engine/autosize.js';
import { openWithLimits } from '../src/engine/autotrade.js';
import { newAccount } from '../src/engine/simulator.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test('1000 на 10 мест: на первую сделку около 100, при цене 90 уходит ровно 90', () => {
  const a = slotSize({ cash: 1000, openCount: 0, maxOpen: 10, price: 90, lot: 1, feeRate: 0 });
  assert.equal(a.ok, true); assert.equal(a.notional, 90); assert.equal(a.qty, 1);
  const b = slotSize({ cash: 1000, openCount: 0, maxOpen: 10, price: 100, lot: 0, feeRate: 0 });
  near(b.notional, 100);
});
test('минимум 185 и лот на 185: берётся лот, следующая сделка получает меньше доли', () => {
  const a = slotSize({ cash: 1000, openCount: 0, maxOpen: 10, min: 185, price: 185, lot: 1, feeRate: 0 });
  assert.equal(a.notional, 185);
  const next = slotSize({ cash: 1000 - 185, openCount: 1, maxOpen: 10, price: 45, lot: 1, feeRate: 0 });
  near(next.target, 815 / 9); assert.equal(next.notional, 90);
});
test('вход не пропускается, если доля меньше минимума: берётся минимум', () => {
  const a = slotSize({ cash: 1000, openCount: 0, maxOpen: 10, min: 250, price: 10, lot: 1, feeRate: 0 });
  assert.equal(a.ok, true); assert.equal(a.notional, 250);
});
test('лот дороже максимума, денег не хватает на лот, мест нет, минимум не набрать', () => {
  assert.equal(slotSize({ cash: 1000, openCount: 0, maxOpen: 10, max: 150, price: 185, lot: 1, feeRate: 0 }).reason, 'lot_above_max');
  assert.equal(slotSize({ cash: 120, openCount: 0, maxOpen: 10, price: 185, lot: 1, feeRate: 0 }).reason, 'no_budget');
  assert.equal(slotSize({ cash: 1000, openCount: 10, maxOpen: 10, price: 5, lot: 1 }).reason, 'max_open');
  assert.equal(slotSize({ cash: 100, openCount: 0, maxOpen: 10, min: 500, price: 5, lot: 0, feeRate: 0 }).reason, 'cash_below_min');
});
test('комиссия входит в свободные деньги: сумма с комиссией не превышает счёт', () => {
  const a = slotSize({ cash: 100, openCount: 0, maxOpen: 1, price: 10, lot: 1, feeRate: 0.01 });
  assert.equal(a.units, 9); assert.ok(a.notional * 1.01 <= 100);
});
test('открытие по слотам: объём, комиссия и счёт сходятся, стоп и тейк по плану', () => {
  const acct = newAccount(1000, { currency: 'RUB' }), decision = { key: 'k', market: 'stock', id: 'SBER', name: 'SBER', hz: 'mid', dir: 'long', signalT: 1000, plan: { atr: 2, stopK: 2, tpK: 3, tf: '1h' }, feeRate: 0.001 };
  const candles = [{ t: 900, o: 90, h: 91, l: 89, c: 90 }, { t: 1100, o: 90, h: 92, l: 89, c: 91 }];
  const r = openWithLimits(acct, [], decision, candles, { riskPct: 1, allowShort: true, minNotional: 0, maxNotional: 0, sizing: 'slots', maxOpen: 10, lot: 1 });
  assert.equal(r.ok, true);
  const p = r.position, spent = p.qty * p.entry + p.feeIn;
  assert.equal(p.qty, 1); near(p.entry, 90.045); near(r.account.cash, 1000 - spent); near(r.account.fees, p.feeIn);
  assert.equal(p.sizing, 'slots'); near(p.riskAmount, p.qty * Math.abs(p.entry - p.stop));
  assert.ok(p.stop < p.entry && p.tp > p.entry);
});
test('режим по риску не меняется, если sizing не задан', () => {
  const acct = newAccount(1000), decision = { key: 'k', market: 'crypto', id: 'LINK-USDT', hz: 'mid', dir: 'long', signalT: 1000, plan: { atr: 2, stopK: 2, tpK: 3, tf: '1h' }, feeRate: 0.001 };
  const r = openWithLimits(acct, [], decision, [{ t: 1100, o: 100, h: 101, l: 99, c: 100 }], { riskPct: 1 });
  assert.equal(r.ok, true); assert.equal(r.position.sizing, undefined);
});
test('плюс и минус по позиции и итоги куплено', () => {
  const p = { dir: 'long', entry: 100, qty: 2, feeIn: 0.2, feeRate: 0.001 };
  const m = markPnl(p, 110); near(m.gross, 20); near(m.abs, 20 - 0.2 - 0.22); near(m.pct, m.abs / 200 * 100);
  assert.ok(markPnl({ ...p, dir: 'short' }, 110).abs < 0); assert.equal(markPnl(p, NaN), null);
  const t = totals([p, { ...p, status: 'closed' }, { ...p, archived: true }]);
  assert.deepEqual(t, { count: 2, open: 1, bought: 400 });
});
