import test from 'node:test';
import assert from 'node:assert/strict';
import { openWithLimits } from '../src/engine/autotrade.js';
import { newAccount } from '../src/engine/simulator.js';
import { toEngineCfg } from '../src/engine/autocfg.js';
import { runCycle } from '../src/engine/autoloop.js';

const dec = (id, dir = 'short', market = 'crypto', hz = 'short') => ({ key: `${market}:${id}:${hz}:${dir}:1`, market, id, name: id, hz, dir, signalT: 1000, plan: { atr: 2, stopK: 1.5, tpK: 3, tf: '15m' }, feeRate: 0.001 });
const candles = [{ t: 900, o: 100, h: 101, l: 99, c: 100 }, { t: 1100, o: 100, h: 101, l: 99.5, c: 100 }];
const base = { riskPct: 1, allowShort: true, sizing: 'slots', maxOpen: 10, lev: 5, minNotional: 0, maxNotional: 0 };
const fill = (n, opts) => { let acct = newAccount(3000); const list = []; const res = []; for (let i = 0; i < n; i++) { const r = openWithLimits(acct, list, dec('A' + i), candles, opts); res.push(r); if (r.ok) { acct = r.account; list.push(r.position); } } return { res, list, acct }; };

test('лимит одинаковых позиций: третий шорт по крипте на том же горизонте отклоняется с причиной same_dir', () => {
  const { res } = fill(3, { ...base, maxSameDir: 2 });
  assert.deepEqual(res.map((r) => r.ok), [true, true, false]);
  assert.equal(res[2].reason, 'same_dir'); assert.match(res[2].text, /лимит 2/);
});

test('лимит не мешает другой стороне, другому горизонту и другому рынку; без maxSameDir лимита нет', () => {
  const { list, acct } = fill(2, { ...base, maxSameDir: 2 });
  assert.equal(openWithLimits(acct, list, dec('L', 'long'), candles, { ...base, maxSameDir: 2 }).ok, true);
  assert.equal(openWithLimits(acct, list, dec('M', 'short', 'crypto', 'mid'), candles, { ...base, maxSameDir: 2 }).ok, true);
  assert.equal(openWithLimits(acct, list, dec('S', 'short', 'stock'), candles, { ...base, maxSameDir: 2 }).ok, true);
  assert.deepEqual(fill(4, base).res.map((r) => r.ok), [true, true, true, true]);
  assert.deepEqual(fill(4, { ...base, maxSameDir: 0 }).res.map((r) => r.ok), [true, true, true, true]);
});

test('закрытая позиция не занимает лимит', () => {
  const { list, acct } = fill(2, { ...base, maxSameDir: 2 });
  list[0] = { ...list[0], status: 'closed' };
  assert.equal(openWithLimits(acct, list, dec('Z'), candles, { ...base, maxSameDir: 2 }).ok, true);
});

test('настройки: по крипте лимит 2, у Мосбиржи 0', () => {
  const cfg = { crypto: { risk: 1, min: 0, max: 0, maxOpen: 5, lev: 5 }, moex: { risk: 1, min: 0, max: 0, maxOpen: 5, lev: 1 }, allowLong: true, allowShort: true, strongOnly: false, minStrength: 0 };
  assert.equal(toEngineCfg(cfg, 'crypto', 0.001).maxSameDir, 2); assert.equal(toEngineCfg(cfg, 'moex', 0.001).maxSameDir, 0);
});

test('цикл автоторговли передаёт лимит: из трёх шортов по крипте открываются два, третий пишется в журнал как same_dir', async () => {
  const NOW = 1.7e12; let acct = newAccount(3000); const pos = [], dlog = [];
  const store = { getAccount: async () => acct, tick: async () => ({ events: [] }), listPositions: async () => pos, listDecisions: async () => dlog, logDecision: async (d) => { dlog.push(d); }, commitOpen: async ({ account, position }) => { acct = account; pos.push(position); } };
  const an = (id) => ({ core: 'core-1', market: 'crypto', id, hz: 'short', dir: 'short', verdict: 'SHORT', strength: 90, calcAt: NOW, quality: { status: 'ok' }, signature: 's', scores: { long: -1, short: 1 },
    spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } }, plan: { entry: 100, stop: 103, tp: 94, atr: 2, stopK: 1.5, tpK: 3, rrNet: 1.9 }, tfs: { '1h': { values: { price: 100, atr: 2, t: 777 }, lights: { short: { ema: 'green', macd: 'green', rsi: 'green' } } } } });
  const out = await runCycle({ now: NOW, accounts: { crypto: { store, enabled: true, cfg: { ...base, feeRate: 0.001, maxSameDir: 2 } } }, candidates: ['X1', 'X2', 'X3'].map((id) => ({ market: 'crypto', id, name: id, hz: 'short' })), analyze: async (c) => an(c.id), priceOf: async () => 100, loadTrack: async () => [], lotOf: () => 0 });
  assert.equal(out.opened.length, 2); assert.equal(pos.length, 2);
  assert.ok(out.skipped.some((s) => s.reason === 'same_dir' && s.id === 'X3')); assert.ok(dlog.some((d) => d.kind === 'skip:same_dir' && d.id === 'X3'));
});
