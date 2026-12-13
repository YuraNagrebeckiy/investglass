import { ema, rsi, macd, atr, last } from './indicators.js';

export const PRESETS = {
  stocks: { rsiMode: 'trend', emaSet: [20, 50, 200], rsiOver: 70, rsiUnder: 30 },
  crypto: { rsiMode: 'trend', emaSet: [20, 50, 200], rsiOver: 75, rsiUnder: 25 },
};

export const HORIZONS = {
  short: [['5m', 1], ['10m', 1], ['15m', 1], ['30m', 1]],
  mid: [['1h', 1], ['4h', 1.5], ['1d', 2]],
  long: [['1d', 1], ['1w', 1.5], ['1M', 1]],
};

const LIGHT = { green: 1, yellow: 0, red: -1 };
const toLight = (s) => (s >= 0.5 ? 'green' : s <= -0.25 ? 'red' : 'yellow');

// Минимум свечей, при котором MACD (35), RSI, ATR и вторая EMA считаются полностью.
// Параметры из профиля (preset.macd, rsiPeriod, atrPeriod) могут увеличить это число; без них результат прежний.
export const minBars = (preset = PRESETS.stocks) => {
  const [f, sl, sg] = preset.macd || [12, 26, 9];
  return Math.max(35, (preset.emaSet && preset.emaSet[1]) || 0, sl + sg, (preset.rsiPeriod || 14) + 1, (preset.atrPeriod || 14) + 1, f + 1);
};

// Относительный объём: объём предпоследней свечи к среднему объёму 20 свечей перед ней. Предпоследняя точно завершена,
// а последняя у Мосбиржи может ещё формироваться и давала бы заниженный объём. Если объёмов нет (валюта, часть копий), результат NaN.
export function volumeRatio(candles) {
  const v = candles.map((x) => +x.v), n = v.length;
  if (n < 12) return NaN;
  const cur = v[n - 2], prev = v.slice(Math.max(0, n - 22), n - 2).filter((x) => Number.isFinite(x) && x > 0);
  if (!(cur > 0) || prev.length < 10) return NaN;
  return cur / (prev.reduce((s, x) => s + x, 0) / prev.length);
}

export function lights(candles, dir, preset = PRESETS.stocks) {
  const c = candles.map((x) => x.c), h = candles.map((x) => x.h), l = candles.map((x) => x.l);
  const d = dir === 'short' ? -1 : 1;
  const m = macd(c, ...(preset.macd || [12, 26, 9])), r = rsi(c, preset.rsiPeriod || 14), a = atr(h, l, c, preset.atrPeriod || 14);
  const [e1, e2, e3] = preset.emaSet.map((n) => ema(c, n));
  const px = last(c), hist = last(m.hist), prev = m.hist[m.hist.length - 2], A = last(a);
  const E1 = last(e1), E2 = last(e2), e3ok = Number.isFinite(last(e3)), E3 = e3ok ? last(e3) : E2;
  const R = last(r), rv = d === 1 ? R : 100 - R;
  let macdL = 'yellow', emaL = 'red', rsiL;
  if (preset.rsiMode === 'reversion') {
    const dm = (hist - prev) * d;
    macdL = dm > 0 ? 'green' : dm < 0 ? 'red' : 'yellow';
    const z = ((px - E2) / A) * -d;
    emaL = z >= 1.5 ? 'green' : z >= 0.5 ? 'yellow' : 'red';
    rsiL = rv <= 35 ? 'green' : rv <= 45 ? 'yellow' : 'red';
  } else {
    if (hist * d < 0) macdL = 'red'; else if (hist * d > 0 && (hist - prev) * d > 0) macdL = 'green';
    // Если для длинной EMA не хватает истории, зелёный не выдаётся: максимум жёлтый.
    if (px * d > E1 * d && E1 * d > E2 * d && E2 * d >= E3 * d) emaL = e3ok ? 'green' : 'yellow';
    else if (px * d > E2 * d) emaL = 'yellow';
    rsiL = rv >= 45 && rv <= 65 ? 'green' : (rv > 65 && rv <= preset.rsiOver) || (rv >= 40 && rv < 45) ? 'yellow' : 'red';
  }
  const volRatio = volumeRatio(candles);
  return { macd: macdL, ema: emaL, rsi: rsiL, price: px, atr: A, rsiValue: R, volRatio };
}

export function evaluate(byTf, dir, horizon = 'mid', preset = PRESETS.stocks) {
  // Профиль может выключить отдельные индикаторы (preset.use.<имя> === false): они не участвуют ни в оценке, ни в итоговом цвете.
  const keys = ['macd', 'ema', 'rsi'].filter((k) => !preset.use || preset.use[k] !== false);
  const agg = Object.fromEntries(keys.map((k) => [k, 0]));
  let wsum = 0, atrRef = NaN, price = NaN, volSum = 0, volW = 0;
  const detail = {};
  const need = minBars(preset);
  const tfs = (preset.tfs && preset.tfs[horizon]) || HORIZONS[horizon];
  for (const [tf, wt] of tfs) {
    if (!byTf[tf] || byTf[tf].length < need) continue;
    const L = lights(byTf[tf], dir, preset);
    detail[tf] = L; wsum += wt;
    for (const k of keys) agg[k] += LIGHT[L[k]] * wt;
    if (Number.isFinite(L.volRatio)) { volSum += L.volRatio * wt; volW += wt; }
    atrRef = L.atr; price = L.price;
  }
  if (!keys.length) return { overall: 'red', indicators: {}, detail: {}, reason: 'нет включённых индикаторов' };
  if (!wsum) return { overall: 'red', indicators: {}, detail, reason: 'нет данных' };
  const indicators = {};
  for (const k of Object.keys(agg)) indicators[k] = toLight(agg[k] / wsum);
  const vals = Object.values(indicators);
  const overall = vals.every((x) => x === 'green') ? 'green' : vals.some((x) => x === 'red') ? 'red' : 'yellow';
  const score = Object.values(agg).reduce((s, x) => s + x, 0) / (keys.length * wsum);
  return { overall, indicators, detail, consensus: score, atr: atrRef, price, volRatio: volW ? volSum / volW : NaN };
}
