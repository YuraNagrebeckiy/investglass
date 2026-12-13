// Профили анализа: для каждого класса актива и горизонта свой набор индикаторов, их параметры и риск-менеджмент.
// Начальные значения равны прежним жёстким (PRESETS, HORIZONS, HZ), поэтому без правок пользователя результаты отбора не меняются.
// Модуль чистый: хранение в браузере и интерфейс подключаются снаружи (override — обычный объект, его можно сохранить как JSON).
import { PRESETS, HORIZONS } from './signal.js';

export const CLASSES = { crypto: 'Крипта', stock: 'Акции', fund: 'Фонды', metal: 'Металлы', fx: 'Валюты', bond: 'Облигации' };
export const HORIZON_KEYS = ['short', 'mid', 'long'];

// Рынок из данных → класс профиля. Неизвестные рынки считаются акциями, как и раньше (пресет «stocks»).
export const classOf = (market) => {
  const m = String(market || '').toLowerCase();
  if (CLASSES[m]) return m;
  return { stocks: 'stock', funds: 'fund', etf: 'fund', metals: 'metal', gold: 'metal', forex: 'fx', currency: 'fx', currencies: 'fx', bonds: 'bond' }[m] || 'stock';
};

// Границы значений: всё, что вне границ или не число, заменяется значением по умолчанию.
export const SPEC = {
  ema: { p1: [2, 100], p2: [3, 200], p3: [5, 400] },
  macd: { fast: [2, 60], slow: [3, 120], sig: [2, 50] },
  rsi: { period: [2, 50], over: [55, 95], under: [5, 45] },
  atr: { period: [2, 50] },
  volume: { min: [0, 5] },
  hz: { stopK: [0.1, 20], tpK: [0.1, 40], minRR: [0.5, 10], minTfs: [1, 6] },
  struct: { len: [1, 30], impulseK: [0.2, 10], fvgK: [0, 5], blockK: [0, 10] },
};
const INT = new Set(['p1', 'p2', 'p3', 'fast', 'slow', 'sig', 'period', 'minTfs', 'len']);

const HZ0 = {
  short: { stopK: 1.5, tpK: 3, main: ['15m', '10m', '30m', '5m'], minRR: 1.5, minTfs: 1, struct: { len: 3, impulseK: 1.5, fvgK: 0.3, blockK: 1 } },
  mid: { stopK: 2, tpK: 4, main: ['1h', '1d'], minRR: 1.5, minTfs: 2, struct: { len: 5, impulseK: 1.5, fvgK: 0.3, blockK: 1 } },
  long: { stopK: 3, tpK: 7.5, main: ['1d', '1w'], minRR: 1.8, minTfs: 2, struct: { len: 10, impulseK: 1.5, fvgK: 0.3, blockK: 1 } },
};

export function defaultProfile(cls, hz) {
  const c = classOf(cls), base = c === 'crypto' ? PRESETS.crypto : PRESETS.stocks;
  if (!HZ0[hz]) throw new Error('Неизвестный горизонт: ' + hz);
  return {
    cls: c, hz: hz,
    ind: {
      ema: { on: true, p1: base.emaSet[0], p2: base.emaSet[1], p3: base.emaSet[2] },
      macd: { on: true, fast: 12, slow: 26, sig: 9 },
      rsi: { on: true, mode: base.rsiMode, period: 14, over: base.rsiOver, under: base.rsiUnder },
      atr: { period: 14 },
      volume: { on: true, min: 0.5 },
      // on: null означает «как задано при запуске сканера»; true/false перекрывают этот параметр.
      structure: { on: null },
    },
    cfg: {
      tfs: HORIZONS[hz].map(([tf, w]) => [tf, w]),
      main: [...HZ0[hz].main], stopK: HZ0[hz].stopK, tpK: HZ0[hz].tpK, minRR: HZ0[hz].minRR, minTfs: HZ0[hz].minTfs,
      struct: { ...HZ0[hz].struct },
    },
  };
}

const num = (v, [lo, hi], def, int) => {
  const x = typeof v === 'string' && v.trim() === '' ? NaN : +v;
  if (!Number.isFinite(x) || x < lo || x > hi) return def;
  return int ? Math.round(x) : x;
};
const bool = (v, def) => (typeof v === 'boolean' ? v : def);

// override: { ind: { rsi: { period: 10 } }, cfg: { stopK: 2.5 } }. Лишние ключи отбрасываются, плохие значения заменяются значениями по умолчанию.
export function resolveProfile(cls, hz, override = null) {
  const p = defaultProfile(cls, hz), o = override && typeof override === 'object' ? override : {};
  const oi = o.ind || {}, oc = o.cfg || {};
  for (const name of Object.keys(SPEC)) {
    if (name === 'hz' || name === 'struct') continue;
    const src = oi[name]; if (!src || typeof src !== 'object') continue;
    for (const k of Object.keys(SPEC[name])) if (k in src) p.ind[name][k] = num(src[k], SPEC[name][k], p.ind[name][k], INT.has(k));
  }
  for (const name of ['ema', 'macd', 'rsi', 'volume']) if (oi[name] && 'on' in oi[name]) p.ind[name].on = bool(oi[name].on, p.ind[name].on);
  if (oi.structure && 'on' in oi.structure) p.ind.structure.on = oi.structure.on === null ? null : bool(oi.structure.on, null);
  if (oi.rsi && (oi.rsi.mode === 'trend' || oi.rsi.mode === 'reversion')) p.ind.rsi.mode = oi.rsi.mode;
  for (const k of Object.keys(SPEC.hz)) if (k in oc) p.cfg[k] = num(oc[k], SPEC.hz[k], p.cfg[k], INT.has(k));
  if (oc.struct && typeof oc.struct === 'object') for (const k of Object.keys(SPEC.struct)) if (k in oc.struct) p.cfg.struct[k] = num(oc.struct[k], SPEC.struct[k], p.cfg.struct[k], INT.has(k));
  // Согласованность: быстрая EMA короче средней, средняя короче длинной; быстрая MACD короче медленной; нижняя граница RSI ниже верхней.
  const e = p.ind.ema; if (!(e.p1 < e.p2 && e.p2 < e.p3)) { const d = defaultProfile(cls, hz).ind.ema; e.p1 = d.p1; e.p2 = d.p2; e.p3 = d.p3; }
  const m = p.ind.macd; if (!(m.fast < m.slow)) { const d = defaultProfile(cls, hz).ind.macd; m.fast = d.fast; m.slow = d.slow; }
  const r = p.ind.rsi; if (!(r.under < r.over)) { const d = defaultProfile(cls, hz).ind.rsi; r.under = d.under; r.over = d.over; }
  if (Array.isArray(oc.tfs)) {
    const ok = oc.tfs.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(+x[1]) && +x[1] > 0 && +x[1] <= 10).map(([t, w]) => [t, +w]);
    if (ok.length) p.cfg.tfs = ok;
  }
  return p;
}

// Профиль → пресет для signal.js (lights/evaluate).
export function toPreset(p) {
  const { ema, macd, rsi, atr } = p.ind;
  return {
    rsiMode: rsi.mode, emaSet: [ema.p1, ema.p2, ema.p3], rsiOver: rsi.over, rsiUnder: rsi.under,
    macd: [macd.fast, macd.slow, macd.sig], rsiPeriod: rsi.period, atrPeriod: atr.period,
    use: { macd: macd.on, ema: ema.on, rsi: rsi.on },
    tfs: { [p.hz]: p.cfg.tfs },
  };
}

// Хранилище переопределений: { crypto: { mid: {...override} } }. Работает с любым объектом вида Storage.
export const STORE_KEY = 'ig_profiles';
export function loadOverrides(storage) {
  try { const v = JSON.parse(storage.getItem(STORE_KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function saveOverride(storage, cls, hz, override) {
  const all = loadOverrides(storage), c = classOf(cls);
  all[c] = all[c] || {};
  if (override == null) delete all[c][hz]; else all[c][hz] = override;
  storage.setItem(STORE_KEY, JSON.stringify(all));
  return all;
}
export const profileFor = (all, cls, hz) => resolveProfile(cls, hz, all && all[classOf(cls)] && all[classOf(cls)][hz]);
