// Точка входа на графике: линии плана (вход, стоп, тейк), маркер входа по сигналу светофора и открытые позиции
// из журнала с текущим результатом. Подключается поверх графика, ничего не меняя в остальных модулях.
// При создании графика актива сообщает о нём событием ig-chart (для перетаскивания стопа и тейка, stopmove.js).
import { chartData, assetKey } from './draw.js';
import { readPlan, openPositions, buildEntry } from './entrylines.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const LS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
let cur = null;

function colors() { return { ok: css('--ok') || '#3F7052', bad: css('--bad') || '#A94841', info: css('--info') || '#4A6B88', warn: css('--warn') || '#8E6420' }; }

function purgeAuto(k) {
  // Старые автоматические отметки входа из журнала рисовались на холсте и оставались навсегда: заменяем их живым слоем.
  const key = 'ig_draw:' + k.market + ':' + k.id, a = LS(key, null);
  if (Array.isArray(a) && a.some((d) => d.auto && d.t === 'entry')) localStorage.setItem(key, JSON.stringify(a.filter((d) => !(d.auto && d.t === 'entry'))));
}

function apply(st) {
  if (!st.el.isConnected) { clearInterval(st.timer); if (cur === st) cur = null; return; }
  const k = assetKey(), candles = chartData();
  if (!k || !candles.length) return;
  const plan = readPlan(), journal = LS('ig_journal', []), pos = openPositions(journal, k);
  const sig = JSON.stringify([plan, pos.map((r) => [r.id, r.price, r.stop, r.tp]), candles.length, candles[candles.length - 1].c, candles[0].t]);
  if (sig === st.sig) return;
  st.sig = sig;
  const zones = (LS('ig_draw:' + k.market + ':' + k.id, []) || []).filter((d) => d.t === 'pos');
  const res = buildEntry({ plan, positions: pos, candles, col: colors(), hasZone: (p) => zones.some((z) => Math.abs(z.e - p) <= Math.abs(p) * 1e-6) });
  st.lines.forEach((l) => { try { st.series.removePriceLine(l); } catch { /* уже удалена */ } });
  st.lines = res.lines.map((o) => st.series.createPriceLine({ ...o, axisLabelVisible: true }));
  try { st.series.setMarkers(res.markers); } catch { /* маркеры недоступны */ }
}

function patch(LW) {
  if (!LW || LW.__ig3) return LW;
  const orig = LW.createChart, copy = { ...LW };
  copy.createChart = function (el, ...a) {
    const ch = orig.call(LW, el, ...a), add = ch.addCandlestickSeries.bind(ch);
    ch.addCandlestickSeries = (...b) => {
      if (el && el.id === 'shChart') { const k = assetKey(); if (k) purgeAuto(k); }
      const s = add(...b);
      if (el && el.id === 'shChart') {
        if (cur) clearInterval(cur.timer);
        const st = { el, series: s, lines: [], sig: '' };
        st.timer = setInterval(() => apply(st), 600);
        cur = st;
        setTimeout(() => apply(st), 250);
        try { window.dispatchEvent(new CustomEvent('ig-chart', { detail: { el, chart: ch, series: s } })); } catch { /* слушатели не обязательны */ }
      }
      return s;
    };
    return ch;
  };
  copy.__ig3 = 1;
  return copy;
}

if (window.LightweightCharts) {
  try { window.LightweightCharts = patch(window.LightweightCharts); } catch { /* оставляем как есть */ }
} else {
  const prev = Object.getOwnPropertyDescriptor(window, 'LightweightCharts');
  Object.defineProperty(window, 'LightweightCharts', {
    configurable: true,
    get() { return prev && prev.get ? prev.get.call(window) : undefined; },
    set(v) {
      if (prev && prev.set) prev.set.call(window, v);
      const now = window.LightweightCharts || v;
      let w = now;
      try { w = patch(now); } catch { /* оставляем как есть */ }
      Object.defineProperty(window, 'LightweightCharts', { value: w, writable: true, configurable: true });
    },
  });
}
