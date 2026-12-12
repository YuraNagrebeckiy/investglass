import test from 'node:test';
import assert from 'node:assert/strict';
import { borrowOptions, borrowNote, loanPct, wipeOutPct } from '../src/engine/borrow.js';
import { buildPosition } from '../src/engine/position.js';

const cfg = { stopK: 2, tpK: 4, minRR: 1.5 };
const r = { id: 'SBER', name: 'Сбер', market: 'stock', dir: 'long', price: 300, atr: 6, horizon: 'mid', needMargin: false };
const base = { equity: 100000, riskPct: 1, feeRate: 0.001, leverage: 1, open: [], cfg };
const vtb = { longOverKey: 0.069, verify: false };

test('список заёмных средств: понятные названия и проценты займа', () => {
  const o = borrowOptions(false);
  assert.deepEqual(o.map((x) => x.lev), [1, 2, 3, 5, 10]);
  assert.match(o[0].label, /Только свои деньги/); assert.match(o[1].label, /Заём у брокера: 50 % позиции, плечо 1:2/); assert.match(o[3].label, /80 % позиции, плечо 1:5/);
  assert.match(borrowOptions(true)[2].label, /Заём у биржи: 67 %/);
  assert.equal(loanPct(10), 90); assert.equal(wipeOutPct(5), 20);
  assert.match(borrowNote(1, false), /без займа|займа и процентов нет/); assert.match(borrowNote(3, false), /КНУР/); assert.match(borrowNote(3, true), /каждый час/); assert.match(borrowNote(10, false), /КПУР/);
});

test('покупка акции с плечом: свои деньги в сделке это доля 1/L, плата за перенос только с займа, лимиты жёсткие', () => {
  const x1 = buildPosition(r, base);
  const x3 = buildPosition(r, { ...base, leverage: 3, carry: { cfg: vtb, nights: 2, keyRate: 16 } });
  assert.equal(x3.own, false); assert.ok(Math.abs(x3.p.margin - x3.p.notional / 3) < 1e-6);
  assert.ok(x3.carryInfo.known && x3.p.carry > 0);
  const borrowed = x3.p.notional * (2 / 3), expectedNight = (borrowed * (0.16 + 0.069)) / 365;
  assert.ok(Math.abs(x3.carryInfo.perNight - expectedNight) < 1e-6, x3.carryInfo.perNight + ' vs ' + expectedNight);
  assert.ok(x3.checks.some((c) => c.id === 'borrow' && c.ok === false && c.hard === false && /у брокера/.test(c.text)));
  assert.ok(x3.qty <= x1.qty && x3.qty > x1.qty * 0.95, 'объём считается от риска, плата за перенос лишь слегка его уменьшает: ' + x3.qty + ' vs ' + x1.qty);
  assert.equal(buildPosition(r, { ...base, leverage: 3, riskPct: 5 }).ok, false);
});

test('без плеча платы за перенос покупки нет, шорт по-прежнему платит за всю позицию', () => {
  const x = buildPosition(r, { ...base, carry: { cfg: vtb, nights: 2, keyRate: 16 } });
  assert.equal(x.carryInfo, null);
  const s = buildPosition({ ...r, dir: 'short' }, { ...base, carry: { cfg: { shortYear: 0.13 }, nights: 1, keyRate: 16 } });
  assert.ok(Math.abs(s.carryInfo.perNight - (s.p.notional * 0.13) / 365) < 1e-6);
});

test('криптоплечо: вариант займа от биржи даёт предупреждение про проценты по часам', () => {
  const c = buildPosition({ ...r, market: 'crypto', id: 'SOL-USDT', price: 100, atr: 2 }, { ...base, leverage: 5 });
  assert.ok(c.checks.some((x) => x.id === 'borrow' && /каждый час/.test(x.text)));
});
