import test from 'node:test';
import assert from 'node:assert/strict';
import { checkLevels, kFromLevels, levelsRecord } from '../src/engine/levels.js';
import { buildPosition } from '../src/engine/position.js';

const r = (o = {}) => ({ id: 'BTC-USDT', market: 'crypto', dir: 'long', price: 100, atr: 2, horizon: 'mid', ...o });
const cfg = { stopK: 2, tpK: 4, minRR: 1.5 };
const base = { equity: 10000, riskPct: 1, feeRate: 0.001, leverage: 1, open: [], cfg };

test('проверка уровней: стоп и тейк с правильных сторон от входа', () => {
  assert.equal(checkLevels({ dir: 'long', entry: 100, stop: 96, tp: 108, atr: 2 }).ok, true);
  assert.equal(checkLevels({ dir: 'long', entry: 100, stop: 101, tp: 108, atr: 2 }).ok, false);
  assert.equal(checkLevels({ dir: 'long', entry: 100, stop: 96, tp: 99, atr: 2 }).ok, false);
  assert.equal(checkLevels({ dir: 'short', entry: 100, stop: 104, tp: 92, atr: 2 }).ok, true);
  assert.equal(checkLevels({ dir: 'short', entry: 100, stop: 96, tp: 92, atr: 2 }).ok, false);
  assert.equal(checkLevels({ dir: 'long', entry: 100, stop: '', tp: 108, atr: 2 }).ok, false);
  assert.equal(checkLevels({ dir: 'long', entry: 100, stop: 96, tp: 108, atr: 0 }).ok, false);
});

test('ваши цены переводятся в коэффициенты ATR и дают в расчёте позиции ровно эти цены', () => {
  for (const [dir, stop, tp] of [['long', 97.3, 112.1], ['short', 103.7, 88.4]]) {
    const k = kFromLevels({ dir, entry: 100, stop, tp, atr: 2 });
    assert.equal(k.ok, true);
    const res = buildPosition(r({ dir }), { ...base, cfg: { ...cfg, stopK: k.stopK, tpK: k.tpK } });
    assert.ok(Math.abs(res.p.stop - stop) < 1e-9, `${dir} stop ${res.p.stop}`);
    assert.ok(Math.abs(res.p.tp - tp) < 1e-9, `${dir} tp ${res.p.tp}`);
    assert.ok(res.p.lossNet > 0 && res.p.rewardNet > 0);
  }
  assert.equal(kFromLevels({ dir: 'long', entry: 100, stop: 101, tp: 108, atr: 2 }).stopK, null);
});

test('чем дальше стоп, тем меньше объём при том же риске', () => {
  const near = kFromLevels({ dir: 'long', entry: 100, stop: 98, tp: 108, atr: 2 }), far = kFromLevels({ dir: 'long', entry: 100, stop: 94, tp: 108, atr: 2 });
  const a = buildPosition(r(), { ...base, cfg: { ...cfg, ...near } }), b = buildPosition(r(), { ...base, cfg: { ...cfg, ...far } });
  assert.ok(a.qty > b.qty);
  assert.ok(Math.abs(a.p.lossNet - b.p.lossNet) / a.p.lossNet < 0.02);
});

test('запись о уровнях: рекомендация и фактические уровни хранятся отдельно, разница видна', () => {
  const same = levelsRecord({ dir: 'long', entry: 100, atr: 2, reco: { stop: 96, tp: 108 }, actual: { stop: 96, tp: 108 } });
  assert.equal(same.edited, false); assert.equal(same.stopDiff.atr, 0);
  const ed = levelsRecord({ dir: 'long', entry: 100, atr: 2, reco: { stop: 96, tp: 108 }, actual: { stop: 98, tp: 112 } });
  assert.equal(ed.edited, true); assert.equal(ed.reco.stop, 96); assert.equal(ed.actual.tp, 112);
  assert.equal(ed.stopDiff.atr, 1); assert.equal(ed.tpDiff.atr, 2); assert.equal(ed.tpDiff.pct, 4);
});
