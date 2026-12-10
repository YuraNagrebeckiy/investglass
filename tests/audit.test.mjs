// Воспроизводимые проверки аудита InvestGlass. Каждый тест описывает ПРАВИЛЬНОЕ поведение.
// Дефекты, подтверждённые аудитом, помечены { todo }: они падают, но не ломают npm test.
// Когда дефект исправлен, уберите пометку todo у соответствующего теста.
import test from 'node:test';
import assert from 'node:assert/strict';
import { macd, rsi } from '../src/engine/indicators.js';
import { lights, evaluate, PRESETS } from '../src/engine/signal.js';
import { riskPlan } from '../src/engine/risk.js';
import { simulateBond } from '../src/engine/bonds.js';

let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
const walk = (n, drift, vol = 3, p0 = 100) => { let c = p0; return Array.from({ length: n }, (_, i) => { c += drift + rnd() * vol; return { t: i, o: c, h: c + vol / 3, l: c - vol / 3, c }; }); };
const TODO = { todo: 'дефект подтверждён аудитом, исправление в плане' };

test('A1 [signal.js lights] EMA200 не должна подменяться EMA50 при короткой истории', TODO, () => {
  let same = 0;
  for (let k = 0; k < 200; k++) {
    const d = walk(120, rnd() * 1.2);
    const a = lights(d, 'long', PRESETS.stocks).ema, b = lights(d, 'long', { ...PRESETS.stocks, emaSet: [20, 50, 50] }).ema;
    if (a === b) same++;
  }
  assert.ok(same < 200, `EMA200 заменена EMA50 в ${same} из 200 рядов; ожидается отдельное состояние «нет данных»`);
});

test('A2 [signal.js evaluate] при 33 свечах MACD недоступен, светофор не должен показывать значение', TODO, () => {
  const d = walk(33, 0.5), m = macd(d.map((x) => x.c));
  assert.ok(Number.isNaN(m.hist.at(-1)), 'контроль: MACD-гистограмма действительно NaN на 33 свечах');
  const r = evaluate({ '1d': d }, 'long', 'mid', PRESETS.stocks);
  assert.ok(r.reason === 'нет данных' || r.detail['1d'] === undefined, `evaluate принял 33 свечи и выдал macd=${r.detail['1d']?.macd}`);
});

test('A3 [signal.js lights] rsiUnder должен влиять на результат (или параметра быть не должно)', TODO, () => {
  let diff = 0;
  for (let k = 0; k < 300; k++) {
    const d = walk(260, rnd() * 1.5);
    const a = lights(d, 'long', { ...PRESETS.stocks, rsiUnder: 5 }).rsi, b = lights(d, 'long', { ...PRESETS.stocks, rsiUnder: 60 }).rsi;
    if (a !== b) diff++;
  }
  assert.ok(diff > 0, 'rsiUnder не изменил светофор RSI ни на одном из 300 рядов');
});

test('A4 [screener.js refresh] стоп должен считаться по ATR того таймфрейма, на котором взят вход', TODO, () => {
  const h1 = walk(260, 0, 0.6), d1 = walk(260, 0, 6);
  const ev = evaluate({ '1h': h1, '1d': d1 }, 'long', 'mid', PRESETS.crypto);
  const entry = h1.at(-1).c;
  const plan = riskPlan({ direction: 'long', entry, atr: ev.atr, equity: 1600, riskPct: 1, stopK: 2, tpK: 3 });
  const atr1h = lights(h1, 'long', PRESETS.crypto).atr;
  const dist = entry - plan.stop;
  assert.ok(Math.abs(dist - 2 * atr1h) / (2 * atr1h) < 0.05, `стоп ${dist.toFixed(2)} вместо ${(2 * atr1h).toFixed(2)} (ATR взят с 1d)`);
});

test('B1 [risk.js] отрицательный капитал не должен давать отрицательный объём', TODO, () => {
  assert.ok(riskPlan({ direction: 'long', entry: 100, atr: 2, equity: -1000 }).qty >= 0);
});
test('B2 [risk.js] нулевая цена входа должна отклоняться, а не давать конечный объём', TODO, () => {
  const r = riskPlan({ direction: 'long', entry: 0, atr: 2, equity: 1000 });
  assert.ok(!(Number.isFinite(r.qty) && r.qty > 0), `qty=${r.qty}`);
});
test('B3 [risk.js] стоп лонга не должен уходить в отрицательную цену без признака ошибки', TODO, () => {
  const r = riskPlan({ direction: 'long', entry: 100, atr: 60, equity: 1000 });
  assert.ok(r.stop > 0 || r.qty === 0 || r.invalid, `stop=${r.stop}, qty=${r.qty}`);
});

for (const ppy of [13, 11, 26, 52]) {
  test(`C1 [bonds.js + bondsIss.js] при payPerYear=${ppy} купоны должны начисляться`, TODO, () => {
    const r = simulateBond({ initial: 100000, months: 24, coupon: 20, feeRate: 0, payPerYear: ppy });
    assert.ok(r.couponNet > 0, `couponNet=${r.couponNet}`);
  });
}

test('C2 [alerts.js price] выражение +null не должно считаться валидной ценой (воспроизведено выражение из кода)', TODO, () => {
  const p = +null;
  assert.ok(!Number.isFinite(p) || p > 0, `price=${p}`);
});

test('D1 [indicators.js rsi] плоский ряд: RSI не должен быть 100', TODO, () => {
  const v = rsi(Array.from({ length: 40 }, () => 100)).at(-1);
  assert.ok(v !== 100, `RSI плоского ряда = ${v}`);
});
