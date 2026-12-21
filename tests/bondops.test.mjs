import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/ledgerstore.js';
import { addBroker, deposit, taxOwed } from '../src/engine/ledger.js';
import { portfolio } from '../src/engine/core.js';
import { buyBonds, bondPayout, bondCost, bondHoldings, bondValue, payoutQty } from '../src/engine/bondops.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const T = Date.parse('2026-12-12T12:00:00Z');
const ok = (r) => { assert.ok(!r.error, r.error); return r; };
const setup = (cash = 50000) => {
  const st = createStore({ storage: mem() });
  ok(st.run((s) => addBroker(s, { brokerId: 'vtb_base', name: 'ВТБ' }, T), { now: T }));
  ok(st.run((s) => deposit(s, 'b1', cash, T), { now: T + 1 }));
  return st;
};
const OFZ = { secid: 'SU26238', name: 'ОФЗ 26238', face: 1000, pricePct: 90, accrued: 10, qty: 10 };

test('покупка: чистая цена, НКД и комиссия списываются с рублёвого счёта, позиция и операция записаны', () => {
  const st = setup(), c = bondCost(OFZ, 0.001);
  assert.deepEqual(c, { clean: 9000, nkd: 100, fee: 9.1, total: 9109.1 });
  const r = ok(st.run((s) => buyBonds(s, 'b1', [OFZ], { feeRate: 0.001, ts: T + 10 }), { now: T + 10 }));
  const s = st.read(), b = s.brokers[0];
  assert.equal(b.cash.RUB, 50000 - 9109.1); assert.equal(b.bonds.SU26238.qty, 10); assert.equal(b.bonds.SU26238.basis, 9009.1); assert.equal(b.bonds.SU26238.nkd, 100);
  assert.equal(r.op.type, 'bondbuy'); assert.equal(r.op.fee, 9.1);
});

test('не хватает денег: понятная ошибка с суммой, состояние не меняется', () => {
  const st = setup(5000), raw = JSON.stringify(st.read());
  const r = st.run((s) => buyBonds(s, 'b1', [OFZ], { feeRate: 0.001, ts: T + 10 }), { now: T + 10 });
  assert.match(r.error, /Не хватает 4109\.10 ₽/); assert.equal(r.short, 4109.1);
  assert.equal(JSON.stringify(st.read()), raw);
});

test('купон в день выплаты: налог с учётом НКД при покупке, деньги и налог в итогах, повтор отклоняется', () => {
  const st = setup();
  ok(st.run((s) => buyBonds(s, 'b1', [OFZ], { feeRate: 0, ts: T }), { now: T + 10 }));
  const r = ok(st.run((s) => bondPayout(s, 'b1', 'SU26238', { date: '2027-01-15', kind: 'coupon', perUnit: 50 }, { ts: T + 99 }), { now: T + 20 }));
  assert.equal(r.gross, 500); assert.equal(r.tax, 52); assert.equal(r.net, 448);
  const s = st.read();
  assert.equal(s.brokers[0].cash.RUB, 50000 - 9100 + 448); assert.equal(s.brokers[0].bonds.SU26238.nkd, 0); assert.equal(s.totals.taxes, 52);
  assert.ok(st.run((x) => bondPayout(x, 'b1', 'SU26238', { date: '2027-01-15', kind: 'coupon', perUnit: 50 }, { ts: T + 99 }), { now: T + 5000 }).duplicate);
  assert.deepEqual(portfolio(s, {}).warnings, []);
});

test('купон не положен лоту, купленному позже чем за 2 дня до выплаты', () => {
  const st = setup();
  ok(st.run((s) => buyBonds(s, 'b1', [OFZ], { ts: Date.parse('2026-12-14T10:00:00Z') }), { now: T + 10 }));
  const pos = st.read().brokers[0].bonds.SU26238;
  assert.equal(payoutQty(pos, '2026-12-15'), 0); assert.equal(payoutQty(pos, '2026-12-16'), 0); assert.equal(payoutQty(pos, '2026-12-17'), 10);
  const r = st.run((s) => bondPayout(s, 'b1', 'SU26238', { date: '2026-12-15', kind: 'coupon', perUnit: 50 }, {}), { now: T + 20 });
  assert.ok(r.skipped);
});

test('амортизация возвращает стоимость покупки, превышение идёт в налоговую базу; погашение закрывает позицию', () => {
  const st = setup();
  ok(st.run((s) => buyBonds(s, 'b1', [{ ...OFZ, accrued: 0 }], { ts: T }), { now: T + 10 }));
  const a = ok(st.run((s) => bondPayout(s, 'b1', 'SU26238', { date: '2027-03-01', kind: 'amort', perUnit: 400 }, { ts: T + 5 }), { now: T + 20 }));
  assert.equal(a.gross, 4000); assert.equal(a.gain, 0); assert.equal(st.read().brokers[0].bonds.SU26238.faceNow, 600); assert.equal(st.read().brokers[0].bonds.SU26238.basis, 5000);
  const m = ok(st.run((s) => bondPayout(s, 'b1', 'SU26238', { date: '2027-06-01', kind: 'amort', perUnit: 600 }, { ts: T + 6 }), { now: T + 5000 }));
  assert.ok(m.closed); assert.equal(m.gain, 1000);
  const b = st.read().brokers[0];
  assert.equal(b.bonds.SU26238, undefined); assert.equal(b.cash.RUB, 50000 - 9000 + 4000 + 6000); assert.equal(b.realizedYtd, 1000); assert.equal(taxOwed(b), 130);
});

test('погашение ниже стоимости покупки даёт убыток в налоговой базе; оценка позиции по цене и без цены', () => {
  const st = setup();
  ok(st.run((s) => buyBonds(s, 'b1', [{ ...OFZ, pricePct: 110, accrued: 0 }], { ts: T }), { now: T + 10 }));
  const [h0] = bondHoldings(st.read(), {}); assert.equal(h0.value, 11000); assert.equal(h0.pnl, null);
  const [h1] = bondHoldings(st.read(), { SU26238: { price: 100, accrued: 5 } }); assert.equal(h1.value, 10050); assert.equal(h1.pnl, -950);
  assert.equal(bondValue(st.read(), { SU26238: { price: 100, accrued: 5 } }), 10050);
  const m = ok(st.run((s) => bondPayout(s, 'b1', 'SU26238', { date: '2027-06-01', kind: 'amort', perUnit: 1000 }, { ts: T + 6 }), { now: T + 5000 }));
  assert.equal(m.gain, -1000); assert.equal(st.read().brokers[0].realizedYtd, -1000);
});

test('купон попадает в реализованный результат: итоги кабинета сходятся без расхождения', () => {
  const st = setup();
  ok(st.run((s) => buyBonds(s, 'b1', [OFZ], { feeRate: 0, ts: T }), { now: T + 10 }));
  const before = st.read();
  assert.ok(Math.abs(portfolio(before, { extra: bondValue(before, {}) }).drift) < 0.005);
  ok(st.run((s) => bondPayout(s, 'b1', 'SU26238', { date: '2027-01-15', kind: 'coupon', perUnit: 50 }, { ts: T + 99 }), { now: T + 20 }));
  const s = st.read(), p = portfolio(s, { extra: bondValue(s, {}) });
  assert.equal(s.ops.find((o) => o.type === 'bondcoupon').gain, 400);
  assert.equal(s.totals.realized, 400); assert.equal(p.realized, 400);
  assert.ok(Math.abs(p.drift) < 0.005, 'drift ' + p.drift);
});
