import test from 'node:test';
import assert from 'node:assert/strict';
import { runCycle } from '../src/engine/autoloop.js';
const NOW = 1_800_000_000_000;
function fake() { const log = []; return { log, store: { getAccount: async () => ({ cash: 1 }), tick: async () => ({ events: [] }), listPositions: async () => [], listDecisions: async () => log.slice(), logDecision: async (d) => { log.push(d); } } }; }
const ctxOf = (store, an, memo) => ({ now: NOW, memo, accounts: { moex: { store, enabled: true, cfg: {} } }, candidates: [{ market: 'stock', id: 'VKCO', name: 'VK', hz: 'mid' }], analyze: async () => an, priceOf: async () => 100, loadTrack: async () => [] });
test('та же причина после перезапуска (пустая память) не пишется повторно, другая причина пишется', async () => {
  const { store, log } = fake();
  await runCycle(ctxOf(store, null, new Map()));
  await runCycle(ctxOf(store, null, new Map()));
  assert.equal(log.filter((d) => d.kind === 'skip:no_data').length, 1);
  await runCycle(ctxOf(store, { verdict: 'LONG', quality: { status: 'ok' } }, new Map()));
  assert.equal(log.filter((d) => d.kind === 'skip:no_plan').length, 1);
  await runCycle({ ...ctxOf(store, null, new Map()), now: NOW + 25 * 3600e3 });
  assert.equal(log.filter((d) => d.kind === 'skip:no_data').length, 2);
});
test('сигнал пропал: в журнал не пишется', async () => {
  const { store, log } = fake();
  await runCycle(ctxOf(store, { verdict: 'WAIT', quality: { status: 'ok' } }, new Map()));
  assert.equal(log.length, 0);
});
