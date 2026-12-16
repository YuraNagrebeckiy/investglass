import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, addBroker } from '../src/engine/ledger.js';
import { addCryptoBroker } from '../src/engine/tradeops.js';
import { cabinetAccount, brokersOf, reserveFunds, releaseFunds, syncClosed } from '../src/engine/cabinetlink.js';
import { runCycle, closeAll } from '../src/engine/autoloop.js';
import { createStore, memoryBackend } from '../src/store/simstore.js';

function cabinet(usd = 1000, rub = 500000) {
  let st = newState();
  st = addCryptoBroker(st, { brokerId: 'okx', name: 'OKX' }).state;
  st = addBroker(st, { brokerId: 'sber', name: 'Сбер' }).state;
  st = addBroker(st, { brokerId: 'tbank', name: 'Т-Банк' }).state;
  st.brokers[0].cash.USD = usd; st.brokers[1].cash.RUB = rub; st.brokers[2].cash.RUB = 1000;
  const seen = new Set();
  return {
    read: () => st,
    run(fn, meta = {}) {
      if (meta.opId && seen.has(meta.opId)) return { duplicate: true, error: 'дубль' };
      const res = fn(st);
      if (res.error) return res;
      st = res.state; if (meta.opId) seen.add(meta.opId);
      return res;
    },
  };
}
const NOW = 1_800_000_000_000;
const L = (e, m, r) => ({ ema: e, macd: m, rsi: r });
const mk = (id, o = {}) => ({
  core: 'core-1', market: 'crypto', id, hz: 'short', verdict: 'LONG', dir: 'long', strength: 80, calcAt: NOW - 60e3, signature: 's',
  quality: { status: 'ok', reasons: [] }, spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } },
  plan: { dir: 'long', entry: 100, stop: 97, tp: 106, atr: 2, stopK: 1.5, tpK: 3, rrNet: 1.9, minRR: 1.5, tf: '1h' },
  tfs: { '1h': { values: { t: 1_799_996_400 } }, '15m': { lights: { long: L('green', 'green', 'green'), short: L('red', 'red', 'red') } } }, ...o,
});
async function setup(cab, budget = 1000, cfg = {}) {
  const store = createStore(memoryBackend());
  await store.initAccount(budget, { currency: 'USDT' });
  const a = { store, enabled: true, cfg: { riskPct: 1, minNotional: 0, maxNotional: 300, maxOpen: 5, feeRate: 0.001, ...cfg },
    reserve: async (p) => reserveFunds(cab, 'crypto', '', p), cancel: async (p) => releaseFunds(cab, { ...p, net: 0, exit: p.entry }), sync: () => syncClosed(store, cab) };
  return { store, accounts: { crypto: a } };
}
const ctxOf = (accounts, an, price = 100.1, extra = {}) => ({ now: NOW, accounts, candidates: [{ market: 'crypto', id: 'ETH-USDT', name: 'ETH', hz: 'short' }], analyze: async () => an, priceOf: async () => price, loadTrack: async () => [], ...extra });

test('счета кабинета для классов и список брокеров', () => {
  const cab = cabinet();
  const c = cabinetAccount(cab.read(), 'crypto'), m = cabinetAccount(cab.read(), 'moex', 'tbank');
  assert.equal(c.cur, 'USD'); assert.equal(c.cash, 1000); assert.equal(m.name, 'Т-Банк'); assert.equal(m.cash, 1000);
  assert.equal(cabinetAccount(cab.read(), 'moex', 'нет такого').name, 'Сбер');
  assert.equal(brokersOf(cab.read(), 'moex').length, 2); assert.equal(brokersOf(cab.read(), 'crypto').length, 1);
  assert.equal(cabinetAccount(newState(), 'crypto'), null);
});
test('вход резервирует деньги в кабинете, выход возвращает с результатом', async () => {
  const cab = cabinet(1000), { store, accounts } = await setup(cab);
  const r1 = await runCycle(ctxOf(accounts, mk('ETH-USDT')));
  assert.equal(r1.opened.length, 1);
  const p = (await store.listPositions())[0], usd1 = cab.read().brokers[0].cash.USD;
  assert.ok(Math.abs(usd1 - (1000 - p.qty * p.entry - p.feeIn)) < 1e-6);
  assert.ok(cab.read().brokers[0].positions[p.id]);
  const track = async () => [{ t: p.fillT + 900, o: 100, h: 100.2, l: p.stop - 0.5, c: 98 }];
  await runCycle(ctxOf(accounts, mk('ETH-USDT', { verdict: 'WAIT' }), 100, { loadTrack: track }));
  const closed = (await store.listPositions())[0], usd2 = cab.read().brokers[0].cash.USD;
  assert.equal(closed.status, 'closed'); assert.equal(closed.fundsReturned, true);
  assert.ok(Math.abs(usd2 - (1000 + closed.net)) < 1e-4);
  assert.equal(cab.read().brokers[0].positions[p.id], undefined);
});
test('не хватает денег в кабинете: вход не проводится, причина с суммами в журнале', async () => {
  const cab = cabinet(50), { store, accounts } = await setup(cab);
  const r = await runCycle(ctxOf(accounts, mk('ETH-USDT')));
  assert.equal(r.opened.length, 0); assert.equal(r.noFunds.length, 1);
  assert.match(r.noFunds[0].text, /Не хватает .* USD \(USDT\) на счёте «OKX»: нужно .*, есть 50\.00/);
  assert.equal((await store.listPositions()).length, 0);
  assert.equal((await store.getAccount()).cash, 1000);
  assert.equal(cab.read().brokers[0].cash.USD, 50);
  assert.ok((await store.listDecisions()).some((d) => d.kind === 'skip:no_funds'));
});
test('брокер не добавлен в кабинете', async () => {
  const cab = cabinet(); cab.run(() => ({ state: { ...newState(), brokers: [] } }));
  const res = reserveFunds(cab, 'crypto', '', { id: 'x', symbol: 'ETH-USDT', market: 'crypto', dir: 'long', qty: 1, entry: 100, feeIn: 0.1 });
  assert.equal(res.ok, false); assert.match(res.text, /Брокер по крипте не добавлен/);
});
test('закрытие всех позиций возвращает деньги в кабинет; отмена входа возвращает резерв', async () => {
  const cab = cabinet(1000), { store, accounts } = await setup(cab);
  await runCycle(ctxOf(accounts, mk('ETH-USDT')));
  const res = await closeAll(store, async () => 101, NOW + 60e3);
  assert.equal(res.closed.length, 1);
  await accounts.crypto.sync();
  const p = (await store.listPositions())[0];
  assert.ok(Math.abs(cab.read().brokers[0].cash.USD - (1000 + p.net)) < 1e-4);
  const cab2 = cabinet(1000), fake = { id: 'k1', symbol: 'SOL-USDT', market: 'crypto', dir: 'long', qty: 2, entry: 50, feeIn: 0.1 };
  assert.ok(reserveFunds(cab2, 'crypto', '', fake).ok);
  assert.ok(Math.abs(cab2.read().brokers[0].cash.USD - 899.9) < 1e-6);
  assert.ok(releaseFunds(cab2, { ...fake, net: 0, exit: 50 }).ok);
  assert.ok(Math.abs(cab2.read().brokers[0].cash.USD - 1000) < 1e-6);
});
