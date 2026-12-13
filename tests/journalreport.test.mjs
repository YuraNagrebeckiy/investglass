import test from 'node:test';
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
const journal = await import('../src/journal.js');

test('журнал: снимок настроек сохраняется при входе, итог при закрытии, выгрузки читаются', () => {
  mem.clear();
  const setup = { v: 1, cls: 'crypto', horizon: 'mid', custom: true, hash: 'abcd1234', profile: { ind: { ema: { p1: 20, p2: 50, p3: 200 }, rsi: { period: 9 } }, cfg: { stopK: 3, tpK: 6, minRR: 1.5, tfs: [['1h', 1], ['1d', 2]] } }, scan: { stopK: 3, tpK: 6 }, structure: null };
  const r = journal.add({ market: 'crypto', symbol: 'BTC-USDT', dir: 'long', price: 100, stop: 97, tp: 106, qty: 2, equity: 1000, horizon: 'mid', lights: { macd: 'green', ema: 'green', rsi: 'green' }, setup });
  assert.equal(journal.all()[0].setup.hash, 'abcd1234');
  journal.close(r.id, 106, 'Автоматически закрыто по тейку', null, { mfe: 0.07, mae: -0.005, at: Date.parse(r.ts) + 6 * 36e5 });
  const c = journal.all()[0];
  assert.equal(c.status, 'closed'); assert.equal(c.outcome.kind, 'tp'); assert.equal(c.outcome.pnlR, 2); assert.equal(c.outcome.durationH, 6); assert.ok(Math.abs(c.outcome.mfeR - 2.3333) < 1e-3);
  assert.equal(c.setup.profile.cfg.stopK, 3);
  assert.ok(journal.fixExit(r.id, 103, 'поправил'));
  assert.equal(journal.all()[0].outcome.pnlR, 1); assert.equal(journal.all()[0].outcome.kind, 'tp');
  const csv = journal.toCSV().split('\n');
  assert.equal(csv.length, 2); assert.ok(csv[0].startsWith('ts;market;symbol')); assert.ok(csv[0].includes(';exitKind;')); assert.ok(csv[1].includes(';crypto;mid;3;6;'));
  const j = JSON.parse(journal.exportJSON());
  assert.equal(j.records.length, 1); assert.equal(j.records[0].outcome.kind, 'tp');
});

test('журнал: ручное закрытие и записи без снимка настроек работают как раньше', () => {
  mem.clear();
  const r = journal.add({ market: 'stocks', symbol: 'SBER', dir: 'short', price: 100, stop: 104, tp: 92, qty: 1 });
  assert.equal(journal.all()[0].setup, undefined);
  journal.close(r.id, 96, 'сам', null);
  const c = journal.all()[0];
  assert.equal(c.outcome.kind, 'manual'); assert.equal(c.pnlR, 1); assert.equal(c.outcome.mfePct, null);
  assert.equal(journal.toCSV().split('\n').length, 2);
});
