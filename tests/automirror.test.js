import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/ledgerstore.js';
import { newState, addBroker, deposit, topUp } from '../src/engine/ledger.js';
import { addCryptoBroker } from '../src/engine/tradeops.js';
import { freezeFunds, thawFunds, frozenOf } from '../src/engine/cabinetlink.js';
import { mirrorOpen, mirrorClose, mirrorCancel, syncMirror, mirrorId, mirroredIn } from '../src/engine/automirror.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
let clock = 1_800_000_000_000;
const now = () => (clock += 5000);
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);

function setup(kind) {
  const storage = mem(), cab = createStore({ storage });
  if (kind === 'moex') {
    cab.run((s) => addBroker(s, { brokerId: 'vtb', name: 'ВТБ' }), { now: now() });
    cab.run((s) => topUp(s, 100000), { now: now() });
    cab.run((s) => deposit(s, 'b1', 200000), { now: now() });
  } else {
    cab.run((s) => addCryptoBroker(s, { brokerId: 'okx', name: 'OKX' }), { now: now() });
    cab.run((s) => { const n = JSON.parse(JSON.stringify(s)); n.brokers[0].cash.USD = 3000; n.brokers[0].lots = { USD: [{ qty: 3000, unit: 83, ts: 1 }] }; n.ops.unshift({ ts: 1, type: 'fxbuy', cur: 'USD', amount: -249000, broker: 'OKX', note: 'тест' }); return { state: n }; }, { now: now() });
  }
  return { storage, cab };
}
const total = (s, cur) => s.brokers.reduce((a, b) => a + (b.cash[cur] || 0) + Object.values(b.positions || {}).filter((p) => p.cur === cur).reduce((x, p) => x + p.margin, 0), 0);
const lotsSum = (s) => s.brokers.reduce((a, b) => a + ((b.lots && b.lots.USD) || []).reduce((x, l) => x + l.qty, 0), 0);
const pos = (o = {}) => ({ id: 'moex:SBER:mid:1', symbol: 'SBER', dir: 'long', qty: 14, entry: 300, feeIn: 4.2, status: 'open', openedAt: 1_800_000_000, ...o });

test('Мосбиржа: вход, закрытие и возврат резерва, деньги сходятся', () => {
  const { cab } = setup('moex');
  assert.ok(freezeFunds(cab, 'moex', 'vtb', 100000, now).ok);
  const t0 = total(cab.read(), 'RUB');
  const o = mirrorOpen(cab, 'moex', pos(), now); assert.ok(o.ok);
  let s = cab.read(), f = frozenOf(s, 'moex');
  near(f.margin, 100000 - 4204.2); assert.ok(s.brokers[0].positions[mirrorId(pos())]);
  near(total(s, 'RUB'), t0 - 4.2);
  const again = mirrorOpen(cab, 'moex', pos(), now); assert.ok(again.ok); assert.equal(cab.read().seq, s.seq);
  const closed = pos({ status: 'closed', net: 120, exit: 308.6, exitT: 1_800_000_500 });
  assert.ok(mirrorClose(cab, closed, now).ok);
  s = cab.read(); f = frozenOf(s, 'moex');
  near(f.margin, 100120); near(total(s, 'RUB'), t0 + 120); assert.equal(Object.keys(s.brokers[0].positions).length, 1); near(s.brokers[0].realizedYtd, 120);
  const again2 = mirrorClose(cab, closed, now); assert.ok(again2.ok && again2.missing); assert.equal(cab.read().seq, s.seq);
  assert.ok(thawFunds(cab, 'moex', 100120, now).ok);
  s = cab.read(); near(s.brokers[0].cash.RUB, 200120); assert.equal(frozenOf(s, 'moex'), null); near(s.brokers[0].realizedYtd, 120);
});

test('Крипта с плечом: ликвидация теряет залог, лоты USD сходятся', () => {
  const { cab } = setup('crypto');
  assert.ok(freezeFunds(cab, 'crypto', 'okx', 2000, now).ok);
  const p = pos({ id: 'crypto:NEAR:mid:1', symbol: 'NEAR-USDT', qty: 1000, entry: 1, margin: 200, lev: 5, feeIn: 0.5 });
  assert.ok(mirrorOpen(cab, 'crypto', p, now).ok);
  let s = cab.read(); near(frozenOf(s, 'crypto').margin, 2000 - 200.5); near(lotsSum(s), s.brokers[0].cash.USD, 1e-6);
  assert.ok(mirrorClose(cab, { ...p, status: 'closed', net: -200.5, exit: 0.8, exitT: 1_800_000_900 }, now).ok);
  s = cab.read(); near(frozenOf(s, 'crypto').margin, 1799.5); assert.equal(Object.keys(s.brokers[0].positions).length, 1);
});

test('Крипта: плюсовая сделка возвращает маржу с результатом', () => {
  const { cab } = setup('crypto');
  freezeFunds(cab, 'crypto', 'okx', 2000, now);
  const p = pos({ id: 'crypto:SOL:mid:2', symbol: 'SOL-USDT', qty: 10, entry: 100, margin: 200, lev: 5, feeIn: 0.5 });
  mirrorOpen(cab, 'crypto', p, now);
  mirrorClose(cab, { ...p, status: 'closed', net: 30, exit: 104, exitT: 1_800_000_900 }, now);
  const s = cab.read(); near(frozenOf(s, 'crypto').margin, 2030); near(total(s, 'USD'), 3030); near(lotsSum(s), s.brokers[0].cash.USD, 1e-6);
});

test('Резерв уходит в ноль и не пропадает', () => {
  const { cab } = setup('moex');
  freezeFunds(cab, 'moex', 'vtb', 4204.2, now);
  assert.ok(mirrorOpen(cab, 'moex', pos(), now).ok);
  let s = cab.read(); near(frozenOf(s, 'moex').margin, 0, 1e-9);
  assert.ok(mirrorClose(cab, pos({ status: 'closed', net: -50, exit: 296, exitT: 1_800_000_500 }), now).ok);
  s = cab.read(); near(frozenOf(s, 'moex').margin, 4154.2);
  assert.ok(thawFunds(cab, 'moex', 4154.2, now).ok);
});

test('Не хватает резерва или резерва нет: кабинет не меняется', () => {
  const { cab } = setup('moex');
  const a = mirrorOpen(cab, 'moex', pos(), now); assert.equal(a.ok, false); assert.ok(a.noReserve);
  freezeFunds(cab, 'moex', 'vtb', 1000, now);
  const before = cab.read(), b = mirrorOpen(cab, 'moex', pos(), now); assert.equal(b.ok, false); assert.ok(b.short > 0);
  assert.equal(cab.read().seq, before.seq);
});

test('Отмена входа возвращает резерв до копейки', () => {
  const { cab } = setup('moex');
  freezeFunds(cab, 'moex', 'vtb', 100000, now);
  mirrorOpen(cab, 'moex', pos(), now);
  assert.ok(mirrorCancel(cab, pos(), now).ok);
  const s = cab.read(); near(frozenOf(s, 'moex').margin, 100000); assert.equal(Object.keys(s.brokers[0].positions).length, 1);
});

test('syncMirror: отметки, повтор безопасен, потеря базы автоторговли восстановима по кабинету', async () => {
  const { cab } = setup('moex');
  freezeFunds(cab, 'moex', 'vtb', 100000, now);
  const rows = new Map(); const sim = { listPositions: async () => [...rows.values()], backend: { batch: async (ops) => { for (const o of ops) rows.set(o.value.id, o.value); } } };
  rows.set('a', pos({ id: 'a' })); rows.set('b', pos({ id: 'b', symbol: 'GAZP', qty: 10, entry: 150, feeIn: 1.5 }));
  let r = await syncMirror(sim, cab, 'moex', now); assert.deepEqual(r.done.sort(), ['a', 'b']); assert.equal(r.failed.length, 0);
  const seq = cab.read().seq; r = await syncMirror(sim, cab, 'moex', now); assert.equal(r.done.length, 0); assert.equal(cab.read().seq, seq);
  rows.set('a', { ...rows.get('a'), status: 'closed', net: 20, exit: 301.5, exitT: 1_800_000_700 });
  r = await syncMirror(sim, cab, 'moex', now); assert.deepEqual(r.done, ['a']); assert.ok(rows.get('a').mirrorClosed);
  const lost = mirroredIn(cab.read(), 'moex'); assert.equal(lost.length, 1); assert.equal(lost[0].id, 'b'); assert.equal(lost[0].pos.symbol, 'GAZP');
});
