import test from 'node:test';
import assert from 'node:assert/strict';
import { entryGate, buildDecision } from '../src/engine/entrygate.js';
import { openWithLimits } from '../src/engine/autotrade.js';
import { newAccount, advance } from '../src/engine/simulator.js';

const NOW = 1_800_000_000_000;
const G = { green: 'green' };
const lights = (e, m, r) => ({ ema: e, macd: m, rsi: r });
const mk = (o = {}) => ({
  core: 'core-1', market: 'crypto', id: 'ETH-USDT', hz: 'short', verdict: 'LONG', dir: 'long', strength: 80, calcAt: NOW - 60e3, signature: 's',
  quality: { status: 'ok', reasons: [] }, spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } },
  plan: { dir: 'long', entry: 100, stop: 97, tp: 106, atr: 2, stopK: 1.5, tpK: 3, rrNet: 1.9, minRR: 1.5, tf: '1h' },
  tfs: { '1h': { values: { t: 1_799_996_400 } }, '15m': { lights: { long: lights('green', 'yellow', 'green'), short: lights('red', 'red', 'red') } } }, ...o,
});
const cfg = { now: NOW };

test('идеальный вход проходит', () => { const g = entryGate(mk(), 100.2, cfg); assert.ok(g.ok); assert.equal(g.dir, 'long'); });
test('нет сигнала, плохие данные, Short выключен, не сильный', () => {
  assert.equal(entryGate(mk({ verdict: 'WAIT' }), 100, cfg).reason, 'no_signal');
  assert.equal(entryGate(mk({ quality: { status: 'insufficient' } }), 100, cfg).reason, 'bad_quality');
  assert.equal(entryGate(mk({ verdict: 'SHORT', dir: 'short' }), 100, { ...cfg, allowShort: false }).reason, 'short_disabled');
  assert.equal(entryGate(mk(), 100, { ...cfg, strongOnly: true }).reason, 'not_strong');
  assert.ok(entryGate(mk({ verdict: 'STRONG_LONG' }), 100, { ...cfg, strongOnly: true }).ok);
});
test('слабый, устаревший, цена ушла, красный на уточнении', () => {
  assert.equal(entryGate(mk(), 100, { ...cfg, minStrength: 90 }).reason, 'weak');
  assert.equal(entryGate(mk({ calcAt: NOW - 3600e3 }), 100, cfg).reason, 'stale');
  assert.equal(entryGate(mk(), 101.5, cfg).reason, 'chased');
  assert.equal(entryGate(mk({ verdict: 'SHORT', dir: 'short' }), 100, cfg).reason, 'entry_red');
});
test('вход по текущей цене и стоп на следующей свече', () => {
  const an = mk(), { decision, candles } = buildDecision(an, { name: 'ETH', price: 100.2, nowSec: 1_800_000_000 + 100, fee: 0.001 });
  const r = openWithLimits(newAccount(1000), [], decision, candles, { maxNotional: 300 });
  assert.ok(r.ok);
  assert.equal(r.position.fillT, candles[0].t);
  assert.ok(Math.abs(r.position.entry - 100.2 * 1.0005) < 1e-9);
  assert.equal(r.position.tf, '15m');
  const next = [{ t: candles[0].t + 900, o: 100, h: 100.5, l: r.position.stop - 0.1, c: 99 }];
  const a = advance(r.position, next);
  assert.ok(a.closed); assert.equal(a.position.exitReason, 'stop');
  const dup = openWithLimits(r.account, [r.position], decision, candles, {});
  assert.equal(dup.reason, 'duplicate');
});
