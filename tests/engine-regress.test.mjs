import test from 'node:test';
import assert from 'node:assert/strict';
import { ema, rsi, macd, atr } from '../src/engine/indicators.js';
import { riskPlan } from '../src/engine/risk.js';
import { evaluate, lights, PRESETS } from '../src/engine/signal.js';

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
const walk = (n, drift, vol = 3) => { let c = 100; return Array.from({ length: n }, (_, i) => { c += drift + rnd() * vol; return { t: i * 86400, o: c, h: c + 1, l: c - 1, c }; }); };

test('RSI 100 для монотонного роста, ATR/EMA/MACD конечны', () => {
  const c = Array.from({ length: 60 }, (_, i) => 100 + i);
  assert.equal(rsi(c, 14).at(-1), 100);
  const h = c.map((x) => x + 1), l = c.map((x) => x - 1);
  assert.ok(Math.abs(atr(h, l, c, 14).at(-1) - 2) < 1e-9);
  assert.ok(Number.isFinite(ema(c, 20).at(-1)) && Number.isFinite(macd(c).hist.at(-1)));
});
test('RSI плоского ряда 50, монотонного падения 0', () => {
  assert.equal(rsi(Array.from({ length: 40 }, () => 100)).at(-1), 50);
  assert.equal(rsi(Array.from({ length: 40 }, (_, i) => 100 - i)).at(-1), 0);
});
test('лонг и шорт зеркальны, funding бьёт по платящей стороне', () => {
  const base = { entry: 100, atr: 2, equity: 10000, feeRate: 0.001, instrument: 'swap', fundingRate8h: 0 };
  const L = riskPlan({ ...base, direction: 'long' }), S = riskPlan({ ...base, direction: 'short' });
  assert.ok(Math.abs((100 - L.stop) - (S.stop - 100)) < 1e-9);
  assert.ok(Math.abs(L.qty - S.qty) / L.qty < 0.01);
  const b2 = { ...base, fundingRate8h: 0.0005, feeRate: 0.0005, holdHours: 48 };
  assert.ok(riskPlan({ ...b2, direction: 'long' }).carry > 0);
  assert.ok(riskPlan({ ...b2, direction: 'short' }).carry < 0);
});
test('обычный план без ошибок: invalid не выставляется, объём положителен', () => {
  const r = riskPlan({ direction: 'long', entry: 100, atr: 2, equity: 1000 });
  assert.equal(r.invalid, undefined); assert.ok(r.qty > 0); assert.ok(r.rrNet > 0);
});
test('рост: EMA зелёная для лонга и красная для шорта на длинной истории', () => {
  const mk = (n) => { let c = 100; return Array.from({ length: n }, () => { c += 0.4 + rnd() * 3; return { o: c, h: c + 1, l: c - 1, c }; }); };
  const data = { '1h': mk(260), '4h': mk(260), '1d': mk(260) };
  const L = evaluate(data, 'long', 'mid'), S = evaluate(data, 'short', 'mid');
  assert.equal(L.indicators.ema, 'green'); assert.equal(S.indicators.ema, 'red'); assert.equal(S.overall, 'red');
});
test('режим возврата к среднему', () => {
  const data = { '1h': walk(260, 0.4), '4h': walk(260, 0.4), '1d': walk(260, 0.4) };
  const p = { ...PRESETS.crypto, rsiMode: 'reversion' };
  assert.equal(evaluate(data, 'short', 'mid', p).indicators.ema, 'green');
  assert.equal(evaluate(data, 'long', 'mid', p).indicators.ema, 'red');
});
test('короткая история без EMA200 не ломает светофор', () => {
  const r = evaluate({ '1d': walk(120, 0.4) }, 'long', 'mid', PRESETS.stocks);
  assert.ok(['green', 'yellow', 'red'].includes(r.overall));
  assert.notEqual(r.indicators.ema, undefined);
});
test('A1: EMA200 не подменяется EMA50, без неё зелёного нет', () => {
  let diff = 0, greenNoE3 = 0;
  for (let k = 0; k < 200; k++) {
    const d = walk(120, rnd() * 1.2);
    const a = lights(d, 'long', PRESETS.stocks).ema, b = lights(d, 'long', { ...PRESETS.stocks, emaSet: [20, 50, 50] }).ema;
    if (a !== b) diff++;
    if (a === 'green') greenNoE3++;
  }
  assert.ok(diff > 0); assert.equal(greenNoE3, 0);
});
test('A2: 33 и 49 свечей: нет данных, 50 свечей: данные есть', () => {
  assert.equal(evaluate({ '1d': walk(33, 0.5) }, 'long', 'mid', PRESETS.stocks).reason, 'нет данных');
  assert.equal(evaluate({ '1d': walk(49, 0.5) }, 'long', 'mid', PRESETS.stocks).reason, 'нет данных');
  assert.equal(evaluate({ '1d': walk(50, 0.5) }, 'long', 'mid', PRESETS.stocks).reason, undefined);
});
test('B1-B3: некорректные входные данные дают нулевой объём и invalid', () => {
  const ok = { direction: 'long', entry: 100, atr: 2, equity: 1000 };
  for (const [p, why] of [[{ equity: -1000 }, 'капитал'], [{ entry: 0 }, 'цены входа'], [{ atr: 60 }, 'отрицательную'], [{ atr: 0 }, 'ATR'], [{ atr: NaN }, 'ATR'], [{ riskPct: -1 }, 'риск'], [{ equity: 0 }, 'капитал']]) {
    const r = riskPlan({ ...ok, ...p });
    assert.equal(r.invalid, true, JSON.stringify(p)); assert.equal(r.qty, 0); assert.equal(r.rrNet, 0); assert.ok(r.reason.includes(why), r.reason);
  }
  assert.equal(riskPlan({ ...ok, direction: 'short', atr: 60 }).invalid, undefined);
});
