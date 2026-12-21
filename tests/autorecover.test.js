import test from 'node:test';
import assert from 'node:assert/strict';
import { planAccount, restoreOps, normalizeCfg, recoverAccounts, reserveReport, CURRENCY } from '../src/engine/autorecover.js';
import { summarize } from '../src/engine/autoview.js';
import { settle } from '../src/engine/simulator.js';

// Хранилище в памяти с тем же интерфейсом, что у simstore: getAccount, listPositions, backend.batch, logDecision.
function mem({ account = null, positions = [] } = {}) {
  const st = { account, positions: [...positions], decisions: [], writes: 0 };
  return {
    st,
    getAccount: async () => st.account,
    listPositions: async () => st.positions,
    logDecision: async (d) => st.decisions.push(d),
    backend: { batch: async (ops) => { st.writes += 1; for (const o of ops) { if (o.store === 'accounts') st.account = o.value; else if (o.store === 'positions') { const i = st.positions.findIndex((p) => p.id === o.value.id); if (i >= 0) st.positions[i] = o.value; else st.positions.push(o.value); } } } },
  };
}
// Кабинет-заглушка с теми же правилами заморозки и возврата: резерв закрывается один раз, повторный возврат невозможен.
function cabinet(cash) {
  const s = { cash: { ...cash }, frozen: { crypto: { margin: 2000, name: 'OKX', brokerId: 'okx' }, moex: { margin: 100000, name: 'ВТБ', brokerId: 'vtb' } }, credits: 0 };
  s.reserveOf = (c) => s.frozen[c] || null;
  s.thaw = (c, finalCash) => { const f = s.frozen[c]; if (!f) return { ok: true, missing: true }; s.cash[c] += finalCash; s.credits += 1; delete s.frozen[c]; return { ok: true }; };
  return s;
}
const logTo = (stores) => async (c, kind, text) => stores[c].logDecision({ key: 'settings', kind, text });

test('план: резерв есть, счёта нет, открытых позиций нет: восстановить', () => {
  assert.equal(planAccount({ reserve: { margin: 2000 }, account: null, positions: [] }).action, 'restore');
  assert.equal(planAccount({ reserve: { margin: 2000 }, account: null, positions: [{ id: 'a', status: 'closed' }] }).action, 'restore');
});
test('план: открытая позиция без счёта не восстанавливается (нет дублирования и потери)', () => {
  assert.equal(planAccount({ reserve: { margin: 2000 }, account: null, positions: [{ id: 'a', status: 'open' }] }).action, 'blocked');
  assert.equal(planAccount({ reserve: { margin: 2000 }, account: null, positions: [{ id: 'a', status: 'review' }] }).action, 'blocked');
});
test('план: без резерва ничего не делаем, со счётом ничего не трогаем', () => {
  assert.equal(planAccount({ reserve: null, account: null, positions: [] }).action, 'none');
  assert.equal(planAccount({ reserve: { margin: 5 }, account: { cash: 1 }, positions: [] }).action, 'ok');
  assert.equal(planAccount({ reserve: { margin: 0 }, account: null, positions: [] }).action, 'blocked');
});
test('восстановление: счёт на сумму резерва, закрытые сделки в архиве, итог ноль', async () => {
  const old = { id: 'x', status: 'closed', net: 5, qty: 1, entry: 1, feeIn: 0, exitT: 1 };
  const s = { crypto: mem({ positions: [old] }), moex: mem() }, cab = cabinet({ crypto: 100, moex: 500 });
  const res = await recoverAccounts({ reserveOf: cab.reserveOf, getStore: (c) => s[c], log: logTo(s), now: () => 1000 });
  assert.deepEqual(res.map((r) => r.action), ['restore', 'restore']);
  assert.equal(s.crypto.st.account.budget, 2000); assert.equal(s.crypto.st.account.cash, 2000); assert.equal(s.crypto.st.account.realized, 0); assert.equal(s.crypto.st.account.currency, 'USDT');
  assert.equal(s.moex.st.account.budget, 100000); assert.equal(s.moex.st.account.currency, 'RUB');
  assert.equal(s.crypto.st.positions[0].archived, true);
  const sm = summarize(s.crypto.st.account, s.crypto.st.positions); assert.equal(sm.ok, true); assert.equal(sm.n, 0);
  assert.ok(s.crypto.st.decisions.some((d) => d.kind === 'run:on' && /создан заново по резерву/.test(d.text)));
});
test('повторный запуск и существующий счёт не перезаписываются', async () => {
  const exist = { id: 'main', budget: 2000, cash: 1500, realized: -10, fees: 1, currency: 'USDT' };
  const s = { crypto: mem({ account: exist }), moex: mem() }, cab = cabinet({});
  await recoverAccounts({ reserveOf: cab.reserveOf, getStore: (c) => s[c], log: logTo(s) });
  assert.equal(s.crypto.st.account, exist); assert.equal(s.crypto.st.writes, 0);
  const w = s.moex.st.writes; await recoverAccounts({ reserveOf: cab.reserveOf, getStore: (c) => s[c], log: logTo(s) });
  assert.equal(s.moex.st.writes, w);
});
test('открытые позиции без счёта: ничего не пишется, причина в журнале', async () => {
  const open = { id: 'o', status: 'open', qty: 1, entry: 1 };
  const s = { crypto: mem({ positions: [open] }), moex: mem() }, cab = cabinet({});
  const res = await recoverAccounts({ classes: ['crypto'], reserveOf: cab.reserveOf, getStore: (c) => s[c], log: logTo(s) });
  assert.equal(res[0].action, 'blocked'); assert.equal(s.crypto.st.writes, 0); assert.equal(s.crypto.st.account, null);
  assert.equal(s.crypto.st.positions.length, 1); assert.equal(s.crypto.st.positions[0].status, 'open');
  assert.ok(s.crypto.st.decisions.some((d) => /не выполнено/.test(d.text)));
});
test('ошибка хранилища одного счёта не ломает другой', async () => {
  const bad = { getAccount: async () => { throw new Error('idb'); }, listPositions: async () => [], backend: { batch: async () => {} } };
  const s = { crypto: bad, moex: mem() }, cab = cabinet({});
  const res = await recoverAccounts({ reserveOf: cab.reserveOf, getStore: (c) => s[c], log: logTo(s) });
  assert.equal(res[0].action, 'error'); assert.equal(res[1].action, 'restore');
});
test('возврат: резерв возвращается в кабинет один раз на сумму счёта, повтор ничего не добавляет', async () => {
  const s = { crypto: mem(), moex: mem() }, cab = cabinet({ crypto: 277.3, moex: 430851.26 });
  await recoverAccounts({ reserveOf: cab.reserveOf, getStore: (c) => s[c], log: logTo(s) });
  for (const c of ['crypto', 'moex']) { const acc = await s[c].getAccount(); assert.equal(cab.thaw(c, acc.cash).ok, true); }
  assert.ok(Math.abs(cab.cash.crypto - 2277.3) < 1e-9 && Math.abs(cab.cash.moex - 530851.26) < 1e-9);
  assert.equal(cab.credits, 2);
  for (const c of ['crypto', 'moex']) cab.thaw(c, (await s[c].getAccount()).cash);
  assert.equal(cab.credits, 2); assert.ok(Math.abs(cab.cash.crypto - 2277.3) < 1e-9);
});
test('настройки: счета без резерва выключаются, остальные остаются; исходный объект не меняется', () => {
  const cfg = { crypto: { on: true, lev: 5 }, moex: { on: true } };
  const r = normalizeCfg(cfg, { crypto: { margin: 1 }, moex: null });
  assert.deepEqual(r.dropped, ['moex']); assert.equal(r.cfg.crypto.on, true); assert.equal(r.cfg.moex.on, false); assert.equal(cfg.moex.on, true); assert.equal(r.cfg.crypto.lev, 5);
});
test('отчёт: где лежат деньги', () => {
  const cab = cabinet({}); delete cab.frozen.moex;
  const r = reserveReport({}, cab.reserveOf);
  assert.deepEqual(r[0], { cls: 'crypto', broker: 'OKX', brokerId: 'okx', margin: 2000, currency: 'USDT' }); assert.equal(r[1].none, true);
  assert.equal(CURRENCY.moex, 'RUB');
});
