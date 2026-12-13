// Снимок показателей в момент выхода из сделки: светофор MACD, EMA и RSI по свечам до времени выхода, значение RSI, ATR и объём,
// светофор на входе для сравнения и какие индикаторы за время сделки поменяли цвет. Нужен, чтобы видеть, как показатели вели себя в этой идее.
import { lights, PRESETS, minBars } from './signal.js';

const fin = (x) => (Number.isFinite(+x) && x !== null && x !== '' ? +x : null);
const KEYS = ['macd', 'ema', 'rsi'];

export function exitSnapshot({ rec, candles, exitPrice, atMs, tf }) {
  const preset = rec.market === 'crypto' ? PRESETS.crypto : PRESETS.stocks;
  const sub = (candles || []).filter((c) => c && Number.isFinite(+c.c) && +c.t * 1000 <= atMs);
  const entry = rec.lights ? { macd: rec.lights.macd || null, ema: rec.lights.ema || null, rsi: rec.lights.rsi || null, overall: rec.lights.overall || null } : null;
  const t0 = Date.parse(rec.ts);
  const base = {
    v: 1, at: new Date(atMs).toISOString(), tf: tf || null, price: fin(exitPrice), entryLights: entry,
    heldH: Number.isFinite(t0) ? Math.max(0, (atMs - t0) / 36e5) : null, moves: (rec.moves || []).length, stopAtExit: fin(rec.stop), tpAtExit: fin(rec.tp),
  };
  if (sub.length < minBars(preset)) return { ...base, lights: null, changed: [], note: 'Свечей до выхода мало для расчёта индикаторов.' };
  const L = lights(sub, rec.dir, preset);
  return {
    ...base, lights: { macd: L.macd, ema: L.ema, rsi: L.rsi }, rsiValue: fin(L.rsiValue), atr: fin(L.atr), volRatio: fin(L.volRatio),
    changed: entry ? KEYS.filter((k) => entry[k] && entry[k] !== L[k]) : [],
  };
}
