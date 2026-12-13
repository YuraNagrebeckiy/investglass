// Сканер «Общий анализ»: по выбранному горизонту (краткосрок, среднесрок, долгосрок) оценивает список активов
// и оставляет только те, где индикаторы на всех таймфреймах горизонта согласны, структура рынка подтверждает направление, а прибыль к риску после комиссий достаточна.
// Модуль не знает о странице и источниках данных: загрузка свечей передаётся снаружи, поэтому его легко проверять.
import { evaluate, HORIZONS, PRESETS } from './signal.js';
import { structureCheck } from './structure.js';
import { toPreset } from './profile.js';

// struct: len — длина свинга (свечей с каждой стороны), impulseK — минимальный ход до пробоя для order block в ATR, fvgK — минимальный разрыв FVG в ATR, blockK — расстояние до противоположной зоны в ATR.
export const HZ = {
  short: { label: 'Краткосрочно', note: 'внутри дня, свечи 5–30 минут', stopK: 1.5, tpK: 3, main: ['15m', '10m', '30m', '5m'], minRR: 1.5, minTfs: 1, struct: { len: 3, impulseK: 1.5, fvgK: 0.3, blockK: 1 } },
  mid: { label: 'Среднесрочно', note: 'вход на пару дней, свечи 1 час – 1 день', stopK: 2, tpK: 4, main: ['1h', '1d'], minRR: 1.5, minTfs: 2, struct: { len: 5, impulseK: 1.5, fvgK: 0.3, blockK: 1 } },
  long: { label: 'Долгосрочно', note: 'от двух недель, свечи 1 день – 1 месяц', stopK: 3, tpK: 7.5, main: ['1d', '1w'], minRR: 1.8, minTfs: 2, struct: { len: 10, impulseK: 1.5, fvgK: 0.3, blockK: 1 } },
};

// Минимальный относительный объём (завершённая свеча к среднему за 20 свечей): ниже сигнал считается неподтверждённым объёмом и не показывается.
// Если объёмов в данных нет (валюта, часть копий), проверка не применяется.
export const MIN_VOL_RATIO = 0.5;

// Результаты последнего просмотра (до фильтра по свечным фигурам): из них карточка актива берёт полные данные.
export const lastRun = { results: [], horizon: null };

export const tfList = (hz) => HORIZONS[hz].map(([tf]) => tf);

// Отношение прибыли к риску после комиссий за вход и выход (ставка за сторону, доля от цены).
export function netRR(price, atr, stopK, tpK, feeRate) {
  const fee = 2 * feeRate * price, reward = tpK * atr - fee, risk = stopK * atr + fee;
  return risk > 0 ? reward / risk : NaN;
}

// Незакрытая свеча не должна давать окончательный сигнал: если источник пометил последнюю свечу как формирующуюся (closed === false), для сигнала она отбрасывается.
// Свечи без признака (Мосбиржа, сохранённые копии) остаются как есть. На график идёт полный набор свечей.
export const closedOnly = (c) => (Array.isArray(c) && c.length && c[c.length - 1].closed === false ? c.slice(0, -1) : c);

export function judge(a, byTf, hz, o = {}) {
  // o.profile (из engine/profile.js) заменяет жёсткие значения на настроенные; без него всё работает как раньше.
  const prof = o.profile || null;
  const cfg = prof ? { ...HZ[hz], ...prof.cfg } : HZ[hz], evalFn = o.evalFn || evaluate;
  const preset = prof ? toPreset(prof) : a.market === 'crypto' ? PRESETS.crypto : PRESETS.stocks;
  const minVol = prof ? (prof.ind.volume.on ? prof.ind.volume.min : 0) : MIN_VOL_RATIO;
  const emaOn = !prof || prof.ind.ema.on;
  const useStructure = prof && prof.ind.structure.on !== null ? prof.ind.structure.on : o.structure;
  const dirs = o.allowShort === false ? ['long'] : ['long', 'short'];
  const sig = Object.fromEntries(Object.entries(byTf).map(([tf, c]) => [tf, closedOnly(c)]));
  for (const dir of dirs) {
    const ev = evalFn(sig, dir, hz, preset);
    if (!ev || ev.overall !== 'green') continue;
    const used = Object.keys(ev.detail || {});
    if (used.length < cfg.minTfs) continue;
    const top = ev.detail[used[used.length - 1]];
    if (emaOn && top && top.ema === 'red') continue;
    if (Number.isFinite(ev.volRatio) && ev.volRatio < minVol) continue;
    const price = Number.isFinite(+a.price) && +a.price > 0 ? +a.price : ev.price, atr = ev.atr;
    if (!(price > 0) || !(atr > 0)) continue;
    const rr = netRR(price, atr, cfg.stopK, cfg.tpK, a.fee ?? 0.001);
    if (!(rr >= cfg.minRR)) continue;
    const mainTf = cfg.main.find((t) => byTf[t] && byTf[t].length) || used[0];
    // Структура рынка на основном таймфрейме (включается параметром structure). Если свечей мало, правило не блокирует, а в результате помечается как непроверенное.
    const structure = useStructure ? structureCheck(sig[mainTf], dir, cfg.struct) : null;
    if (structure && structure.ok === false) continue;
    const d = dir === 'short' ? -1 : 1;
    return {
      id: a.id, name: a.name, market: a.market, dir, needMargin: dir === 'short' && (a.market === 'stock' || a.market === 'fund' || a.market === 'metal'),
      price, atr, atrPct: (atr / price) * 100, consensus: ev.consensus, lights: ev.indicators, detail: ev.detail, tfs: used, volRatio: Number.isFinite(ev.volRatio) ? ev.volRatio : null,
      stop: price - d * cfg.stopK * atr, tp: price + d * cfg.tpK * atr, rr, fee: a.fee ?? 0.001, mainTf, main: byTf[mainTf] || [], byTf, horizon: hz, structure, cfg: { stopK: cfg.stopK, tpK: cfg.tpK, minRR: cfg.minRR, minTfs: cfg.minTfs, struct: cfg.struct },
      score: ev.consensus * Math.min(rr, 4) * (structure && structure.quality === 'pullback' ? 1.15 : 1),
    };
  }
  return null;
}

export async function runScan(assets, hz, { load, concurrency = 6, onProgress = () => {}, isCancelled = () => false, evalFn, allowShort = true, structure = false, profileFor = null } = {}) {
  const out = [], stats = { total: assets.length, done: 0, noData: 0, passed: 0, current: '' };
  let i = 0;
  const worker = async () => {
    while (i < assets.length && !isCancelled()) {
      const a = assets[i++];
      stats.current = a.name || a.id;
      try {
        const byTf = {};
        const prof = profileFor ? profileFor(a, hz) : null, tfs = prof ? prof.cfg.tfs.map(([t]) => t) : tfList(hz);
        await Promise.all(tfs.map(async (tf) => { try { const c = await load(a, tf); if (Array.isArray(c) && c.length) byTf[tf] = c; } catch { /* таймфрейм недоступен */ } }));
        if (!Object.keys(byTf).length) stats.noData++;
        else { const r = judge(a, byTf, hz, { evalFn, allowShort, structure, profile: prof }); if (r) { out.push(r); stats.passed++; } }
      } catch { stats.noData++; }
      stats.done++;
      onProgress({ ...stats });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  out.sort((x, y) => y.score - x.score);
  lastRun.results = out.slice(); lastRun.horizon = hz;
  return { results: out, stats: { ...stats, cancelled: isCancelled() } };
}
