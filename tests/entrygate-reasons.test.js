import test from 'node:test';
import assert from 'node:assert/strict';
import { entryGate } from '../src/engine/entrygate.js';
const NOW = 1_800_000_000_000;
const lights = (e, m, r) => ({ ema: e, macd: m, rsi: r });
const mk = (o = {}) => ({
  core: 'core-1', market: 'crypto', id: 'ETH-USDT', hz: 'short', verdict: 'LONG', dir: 'long', strength: 80, calcAt: NOW - 60e3, signature: 's',
  quality: { status: 'ok', reasons: [] }, spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } },
  plan: { dir: 'long', entry: 100, stop: 97, tp: 106, atr: 2, stopK: 1.5, tpK: 3, rrNet: 1.9, minRR: 1.5, tf: '1h' },
  tfs: { '1h': { values: { t: 1_799_996_400 } }, '15m': { lights: { long: lights('green', 'yellow', 'green'), short: lights('red', 'red', 'red') } } }, ...o,
});
const cfg = { now: NOW };
test('идеальный вход проходит, нет сигнала при плане', () => { assert.ok(entryGate(mk(), 100.2, cfg).ok); assert.equal(entryGate(mk({ verdict: 'WAIT' }), 100, cfg).reason, 'no_signal'); assert.equal(entryGate(mk({ verdict: 'SHORT', dir: 'short' }), 100, cfg).reason, 'entry_red'); });

test('нет плана: причины разделены (нет данных, мало данных, сигнал пропал, сигнал без плана)', () => {
  assert.equal(entryGate(null, 100, cfg).reason, 'no_data');
  assert.equal(entryGate(undefined, 100, cfg).reason, 'no_data');
  assert.equal(entryGate({ verdict: 'WAIT', quality: { status: 'ok' } }, 100, cfg).reason, 'no_signal');
  assert.equal(entryGate({ quality: { status: 'ok' } }, 100, cfg).reason, 'no_signal');
  assert.equal(entryGate({ verdict: 'WAIT', quality: { status: 'insufficient' } }, 100, cfg).reason, 'bad_quality');
  assert.equal(entryGate(mk({ plan: null }), 100, cfg).reason, 'no_plan');
  assert.equal(entryGate(mk({ spec: null }), 100, cfg).reason, 'no_plan');
  assert.equal(entryGate(mk({ plan: null, verdict: 'SHORT', dir: 'short' }), 100, cfg).reason, 'no_plan');
});
