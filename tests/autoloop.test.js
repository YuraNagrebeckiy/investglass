import test from 'node:test';
import assert from 'node:assert/strict';
import { runCycle, closeAll } from '../src/engine/autoloop.js';
import { createStore, memoryBackend } from '../src/store/simstore.js';

const NOW = 1_800_000_000_000;
const L = (e, m, r) => ({ ema: e, macd: m, rsi: r });
const mk = (id, o = {}) => ({
  core: 'core-1', market: 'crypto', id, hz: 'short', verdict: 'LONG', dir: 'long', strength: 80, calcAt: NOW - 60e3, signature: 's',
  quality: { status: 'ok', reasons: [] }, spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } },
  plan: { dir: 'long', entry: 100, stop: 97, tp: 106, atr: 2, stopK: 1.5, tpK: 3, rrNet: 1.9, minRR: 1.5, tf: '1h' },
  tfs: { '1h': { values: { t: 1_799_996_400 } }, '15m': { lights: { long: L('green', 'green', 'green'), short: L('red', 'red', 'red') } } }, ...o,
});
async function setup(cfg = {}, budget = 1000) {
  const store = createStore(memoryBackend());
  await store.initAccount(budget, { currency: 'USDT' });
  const accounts = { crypto: { store, enabled: true, cfg: { riskPct: 1, minNotional: 0, maxNotional: 300, maxOpen: 5, feeRate: 0.001, ...cfg } } };
  return { store, accounts };
}
const base = (accounts, an, price = 100.1, extra = {}) => ({
  now: NOW, accounts, candidates: [{ market: 'crypto', id: 'ETH-USDT', name: 'ETH', hz: 'short' }],
  analyze: async () => an, priceOf: async () => price, loadTrack: async () => [], ...extra,
});

test('открывает позицию, списывает деньги и пишет решение; повтор по тому же сигналу не открывает вторую', async () => {
  const { store, accounts } = await setup();
  const ctx = base(accounts, mk('ETH-USDT'));
  const r1 = await runCycle(ctx);
  assert.equal(r1.opened.length, 1);
  const acc = await store.getAccount(), pos = await store.listPositions();
  assert.equal(pos.length, 1);
  assert.ok(acc.cash < 1000 && Math.abs(acc.cash - (1000 - pos[0].qty * pos[0].entry - pos[0].feeIn)) < 1e-6);
  assert.ok(pos[0].qty * pos[0].entry <= 300 + 1e-6);
  const r2 = await runCycle(ctx);
  assert.equal(r2.opened.length, 0);
  assert.equal((await store.listPositions()).length, 1);
  assert.ok((await store.listDecisions()).some((d) => d.kind === 'open'));
});
test('нет сигнала молчит, причина отказа пишется один раз', async () => {
  const { store, accounts } = await setup();
  await runCycle(base(accounts, mk('ETH-USDT', { verdict: 'WAIT' })));
  assert.equal((await store.listDecisions()).length, 0);
  const memo = new Map(), ctx = base(accounts, mk('ETH-USDT'), 103, { memo });
  await runCycle(ctx); await runCycle(ctx);
  const d = (await store.listDecisions()).filter((x) => x.kind === 'skip:chased');
  assert.equal(d.length, 1);
});
test('выключенный или отсутствующий счёт, лимит открытых позиций', async () => {
  const { store, accounts } = await setup({ maxOpen: 1 });
  accounts.crypto.enabled = false;
  assert.equal((await runCycle(base(accounts, mk('ETH-USDT')))).opened.length, 0);
  accounts.crypto.enabled = true;
  const ctx = base(accounts, mk('ETH-USDT'), 100.1, { candidates: [{ market: 'crypto', id: 'ETH-USDT', name: 'ETH', hz: 'short' }, { market: 'crypto', id: 'SOL-USDT', name: 'SOL', hz: 'short' }], analyze: async (c) => mk(c.id) });
  const r = await runCycle(ctx);
  assert.equal(r.opened.length, 1);
  assert.ok(r.skipped.some((s) => s.reason === 'max_open'));
  assert.equal((await runCycle(base({ moex: accounts.crypto }, mk('X'), 100, { candidates: [{ market: 'crypto', id: 'X', hz: 'short' }] }))).opened.length, 0);
});
test('стоп закрывает позицию и возвращает деньги', async () => {
  const { store, accounts } = await setup();
  await runCycle(base(accounts, mk('ETH-USDT')));
  const p = (await store.listPositions())[0];
  const track = async () => [{ t: p.fillT + 900, o: 100, h: 100.2, l: p.stop - 0.5, c: 98 }];
  const r = await runCycle(base(accounts, mk('ETH-USDT', { verdict: 'WAIT' }), 100, { loadTrack: track }));
  assert.ok(r.events.some((e) => e.type === 'stop'));
  const acc = await store.getAccount(), closed = (await store.listPositions())[0];
  assert.equal(closed.status, 'closed');
  assert.ok(Math.abs(acc.cash - (1000 + closed.net)) < 1e-6);
});
test('закрытие всех позиций по текущей цене', async () => {
  const { store, accounts } = await setup();
  await runCycle(base(accounts, mk('ETH-USDT')));
  const res = await closeAll(store, async () => 101, NOW + 60e3);
  assert.equal(res.closed.length, 1); assert.equal(res.failed.length, 0);
  const acc = await store.getAccount(), p = (await store.listPositions())[0];
  assert.equal(p.exitReason, 'manual_close');
  assert.ok(Math.abs(acc.cash - (1000 + p.net)) < 1e-6);
});
