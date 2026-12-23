// Графики для сообщений Telegram: два изображения на сообщение. Первое: график идеи на СТАРШЕМ таймфрейме (подтверждающем, до 200 свечей истории) со входом, стопом, целью, уровнями, структурой и EMA ядра.
// Второе: свечи основного таймфрейма с RSI, MACD и уровнями сделки. В заголовке каждого графика указан таймфрейм. Рисуют те же функции, что карточка приложения (engine/ideachart.js, engine/svgchart.js), по реальным свечам.
// Работает в браузере (источники свечей okx.js и moex.js). tgCharts() не обращается к сети: свечи передаются по таймфреймам.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { ideaChart } from './engine/ideachart.js';
import { candleChart } from './engine/svgchart.js';
import { levelsFrom } from './engine/sr.js';
import { resample4h } from './engine/resample.js';

const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
export const HIST = 200, MAIN_SHOW = 90;
export const clean = (arr) => (arr || []).map((c) => ({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c })).filter((c) => [c.o, c.h, c.l, c.c].every(Number.isFinite));
export const fmtX = (tf) => (c) => {
  const d = new Date(c.t > 1e12 ? c.t : c.t * 1000);
  return /^(1d|1w|1M)/.test(String(tf)) ? d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' }) : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
// Свечи таймфрейма: загруженные напрямую или собранные из младшего (у Мосбиржи 4h собирается из 1h).
export function candlesFor(byTf, spec, tf) {
  const raw = byTf && byTf[tf];
  if (raw && raw.length) return raw;
  const d = spec && spec.derived && spec.derived[tf];
  return d && byTf && byTf[d] && byTf[d].length ? resample4h(byTf[d]) : [];
}
export function loadCandles(market, id, tf) {
  if (market === 'crypto') return NO_OKX.has(tf) ? Promise.reject(new Error('tf')) : okx.candles(id, tf, 300);
  if (NO_MOEX.has(tf)) return Promise.reject(new Error('tf'));
  if (market === 'fx') return moex.fx(String(id).replace('RUB', ''), tf).then((r) => r.candles);
  return moex.candles(id, tf);
}
export async function loadByTf(market, id, spec) {
  const byTf = {};
  await Promise.all(spec.tfs.map(async (tf) => { try { byTf[tf] = await loadCandles(market, id, tf); } catch { /* таймфрейма нет: график построится по остальным */ } }));
  return byTf;
}

// { name, dir, plan: { entry, stop, tp }, spec, byTf, exitPrice } -> { svgs, why, tfs }
export function tgCharts({ name, dir = 'long', plan, spec, byTf, exitPrice = null }) {
  try {
    const r = spec.roles, emas = spec.ema || [], p = plan || {};
    const old = clean(candlesFor(byTf, spec, r.confirm)), pri = clean(candlesFor(byTf, spec, r.primary));
    const levels = [{ v: p.entry, label: 'Вход', color: '#8b949e' }, { v: p.stop, label: 'Стоп', color: '#f85149' }, { v: p.tp, label: 'Цель', color: '#2ea043' }];
    if (Number.isFinite(exitPrice)) levels.push({ v: exitPrice, label: 'Выход', color: '#d29922' });
    const layers = { entry: true, stop: true, tp: true, sr: true, ema: true, swings: true, bos: true, ob: true, fvg: true };
    const bigTf = old.length >= 20 ? r.confirm : r.primary, big = old.length >= 20 ? old : pri;
    const svgs = [], notes = [];
    if (big.length >= 10) svgs.push(ideaChart({ candles: big, dir, entry: p.entry, stop: p.stop, tp: p.tp, sr: levelsFrom(big), show: HIST, offset: 0, ema: emas, xlabel: fmtX(bigTf), title: `${name} · ${bigTf}${bigTf === r.confirm ? ' (старший таймфрейм)' : ' (основной таймфрейм)'}`, layers }));
    else notes.push(`нет свечей ${bigTf} для графика (получено ${big.length})`);
    if (pri.length >= 10) svgs.push(candleChart({ candles: pri, show: MAIN_SHOW, ema: emas, levels, rsi: true, macd: true, xlabel: fmtX(r.primary), title: `${name} · ${r.primary} (основной таймфрейм, RSI и MACD)` }));
    else notes.push(`нет свечей ${r.primary} для графика (получено ${pri.length})`);
    const out = svgs.filter(Boolean);
    return { svgs: out, why: out.length ? '' : notes.join('; ') || 'график не нарисовался', tfs: out.length ? (bigTf === r.confirm ? `${r.confirm} старший, ${r.primary} основной` : `${r.primary} основной`) : '' };
  } catch (e) { return { svgs: [], why: 'ошибка рисования: ' + e.message, tfs: '' }; }
}
