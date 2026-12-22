import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/ledgerstore.js';
import { addBroker, deposit, topUp } from '../src/engine/ledger.js';
import { freezeFunds, thawFunds, frozenOf, mirroredOpen } from '../src/engine/cabinetlink.js';
import { mirrorOpen, mirrorClose, syncMirror, mirroredIn } from '../src/engine/automirror.js';
import { planAccount, recoverAccounts } from '../src/engine/autorecover.js';
import { summarize } from '../src/engine/autoview.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
let clock = 1_800_000_000_000;
const now = () => (clock += 5000);
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const pos = (o = {}) => ({ id: 'moex:SBER:mid:1', symbol: 'SBER', dir: 'long', qty: 14, entry: 300, feeIn: 4.2, status: 'open', openedAt: 1_800_000_000, ...o });
function simStore({ account = null, positions = [] } = {}) {
  const st = { account, rows: new Map(positions.map((p) => [p.id, p])), decisions: [] };
  return { st, getAccount: async () => st.account, listPositions: async () => [...st.rows.values()], logDecision: async (d) => st.decisions.push(d),
    backend: { batch: async (ops) => { for (const o of ops) { if (o.store === 'accounts') st.account = o.value; else st.rows.set(o.value.id, o.value); } } } };
}
function cabinet() {
  const cab = createStore({ storage: mem() });
  cab.run((s) => addBroker(s, { brokerId: 'vtb', name: 'ВТБ' }), { now: now() });
  cab.run((s) => topUp(s, 100000), { now: now() });
  cab.run((s) => deposit(s, 'b1', 200000), { now: now() });
  freezeFunds(cab, 'moex', 'vtb', 100000, now);
  return cab;
}

test('возврат резерва ждёт проведения закрытий: двойного зачисления нет', () => {
  const cab = cabinet();
  mirrorOpen(cab, 'moex', pos(), now);
  const before = cab.read(), t = thawFunds(cab, 'moex', 100120, now);
  assert.equal(t.ok, false); assert.ok(t.pending); assert.equal(cab.read().seq, before.seq);
  assert.equal(mirroredOpen(cab.read(), 'moex').length, 1);
  assert.ok(mirrorClose(cab, pos({ status: 'closed', net: 120, exit: 308.6, exitT: 1_800_000_500 }), now).ok);
  assert.ok(thawFunds(cab, 'moex', 100120, now).ok);
  const s = cab.read(); near(s.brokers[0].cash.RUB, 200120); near(s.brokers[0].realizedYtd, 120); assert.equal(frozenOf(s, 'moex'), null);
  assert.equal(thawFunds(cab, 'moex', 100120, now).ok, true); near(cab.read().brokers[0].cash.RUB, 200120);
});

test('без проведённых позиций возврат работает как раньше', () => {
  const cab = cabinet();
  assert.ok(thawFunds(cab, 'moex', 100500, now).ok);
  near(cab.read().brokers[0].cash.RUB, 200500);
});

test('план восстановления: позиции из кабинета разрешают восстановление, чужие открытые позиции блокируют', () => {
  const m = [{ id: 'a', pos: pos({ id: 'a' }) }];
  assert.equal(planAccount({ reserve: { margin: 500 }, account: null, positions: [{ id: 'a', status: 'open' }], mirrored: m }).action, 'restore');
  assert.equal(planAccount({ reserve: { margin: 500 }, account: null, positions: [{ id: 'zzz', status: 'open' }], mirrored: m }).action, 'blocked');
  assert.equal(planAccount({ reserve: { margin: 0 }, account: null, positions: [], mirrored: m }).action, 'restore');
  assert.equal(planAccount({ reserve: { margin: 0 }, account: null, positions: [], mirrored: [] }).action, 'blocked');
});

test('потеря базы: счёт и открытые позиции восстанавливаются из кабинета, деньги сходятся, дальше всё закрывается один раз', async () => {
  const cab = cabinet();
  mirrorOpen(cab, 'moex', pos({ id: 'a' }), now); mirrorOpen(cab, 'moex', pos({ id: 'b', symbol: 'GAZP', qty: 10, entry: 150, feeIn: 1.5 }), now);
  const sim = simStore();
  const log = async (c, kind, text) => sim.logDecision({ kind, text });
  const res = await recoverAccounts({ classes: ['moex'], reserveOf: (c) => frozenOf(cab.read(), c), mirroredOf: (c) => mirroredIn(cab.read(), c), getStore: () => sim, log, now: () => 1000 });
  assert.equal(res[0].action, 'restore');
  const acc = sim.st.account, ps = await sim.listPositions(), v = frozenOf(cab.read(), 'moex').margin;
  near(acc.cash, v); near(acc.budget, 100000); near(acc.fees, 5.7); assert.equal(ps.length, 2); assert.ok(ps.every((p) => p.mirrored && p.status === 'open'));
  assert.equal(summarize(acc, ps).ok, true);
  assert.ok(sim.st.decisions.some((d) => /Открытых позиций восстановлено из кабинета: 2/.test(d.text)));
  const again = await recoverAccounts({ classes: ['moex'], reserveOf: (c) => frozenOf(cab.read(), c), mirroredOf: (c) => mirroredIn(cab.read(), c), getStore: () => sim, log });
  assert.equal(again[0].action, 'ok');
  for (const id of ['a', 'b']) { const p = sim.st.rows.get(id); sim.st.rows.set(id, { ...p, status: 'closed', net: id === 'a' ? 100 : -20, exit: 1, exitT: 1_800_000_900 }); }
  const sy = await syncMirror(sim, cab, 'moex', now); assert.equal(sy.failed.length, 0); assert.equal(mirroredOpen(cab.read(), 'moex').length, 0);
  near(frozenOf(cab.read(), 'moex').margin, 100080);
  assert.ok(thawFunds(cab, 'moex', 100080, now).ok); near(cab.read().brokers[0].cash.RUB, 200080); near(cab.read().brokers[0].realizedYtd, 80);
});
