import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPosition, isOwnFunds, openMargin } from '../src/engine/position.js';

const cfg = { stopK: 2, tpK: 4, minRR: 1.5 };
const r = { id: 'SBER', name: 'Сбер', market: 'stock', dir: 'long', price: 300, atr: 6, horizon: 'mid', needMargin: false };
const base = { equity: 100000, riskPct: 1, feeRate: 0.001, leverage: 1, open: [], cfg };
const chk = (x, id) => x.checks.find((c) => c.id === id);
const rec = (symbol, loss, margin) => ({ status: 'open', market: 'stocks', symbol, dir: 'long', price: 100, stop: 90, qty: 1, plan: { lossNet: loss, margin } });

test('режим: покупка своими деньгами без плеча свободна, плечо, шорт и строгий режим дают жёсткие лимиты', () => {
  assert.equal(isOwnFunds(r, 1, false), true);
  assert.equal(isOwnFunds(r, 2, false), false); assert.equal(isOwnFunds({ ...r, dir: 'short' }, 1, false), false); assert.equal(isOwnFunds(r, 1, true), false);
});

test('своими деньгами можно войти на всю сумму: риск 100 % ограничен капиталом, убыток по стопу равен расстоянию до стопа, запись разрешена', () => {
  const x = buildPosition(r, { ...base, riskPct: 100 });
  assert.equal(x.own, true); assert.equal(x.ok, true);
  assert.ok(x.p.margin <= 100000 && x.p.margin > 99000, 'на всю сумму: ' + x.p.margin);
  assert.ok(x.lossPct > 2 && x.lossPct < 6, 'убыток по стопу около 4 %: ' + x.lossPct);
  assert.equal(chk(x, 'lossPct').ok, false); assert.equal(chk(x, 'lossPct').hard, false); assert.equal(chk(x, 'capped').ok, false);
});

test('суммарный риск открытых позиций у своих денег только предупреждение, с разбором, сколько занято и сколько добавит новая', () => {
  const x = buildPosition(r, { ...base, open: [rec('A', 5500, 10000)] });
  const c = chk(x, 'openRisk');
  assert.equal(x.ok, true); assert.equal(c.ok, false); assert.equal(c.hard, false); assert.match(c.text, /уже открыто 5\.50 %/);
});

test('жёсткая проверка свободных денег: открытые позиции занимают капитал', () => {
  const x = buildPosition(r, { ...base, riskPct: 100, open: [rec('A', 100, 50000)] });
  assert.equal(x.ok, false); assert.equal(chk(x, 'freeFunds').ok, false); assert.equal(chk(x, 'freeFunds').hard, true);
  const y = buildPosition(r, { ...base, riskPct: 1, open: [rec('A', 100, 50000)] });
  assert.equal(y.ok, true); assert.equal(chk(y, 'freeFunds').ok, true);
  assert.equal(openMargin([{ status: 'open', market: 'stocks', price: 10, qty: 4, lev: 2 }], 'stock'), 20);
});

test('с плечом, в шорт и в строгом режиме лимиты остаются жёсткими', () => {
  for (const o of [{ leverage: 2 }, { strict: true }]) {
    const x = buildPosition(r, { ...base, riskPct: 5, ...o });
    assert.equal(x.own, false); assert.equal(x.ok, false); assert.equal(chk(x, 'riskCap').ok, false); assert.equal(chk(x, 'riskCap').hard, true);
  }
  const s = buildPosition({ ...r, dir: 'short', needMargin: true }, { ...base, open: [rec('A', 5500, 1000)] });
  assert.equal(s.ok, false); assert.equal(chk(s, 'openRisk').hard, true); assert.match(chk(s, 'openRisk').text, /уже открыто/);
});
