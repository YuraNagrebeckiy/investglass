// Профессиональный график актива: к «графику идеи» (engine/ideachart.js) добавляются EMA 20, 50 и 200 и нижние панели с теми же индикаторами, что считает анализ:
// объём, RSI, MACD, ATR и светофор по каждой свече. Все панели выровнены по свечам графика идеи: у них те же ширина, поля и положение свечей.
// Чистые функции: на входе свечи и положение окна, на выходе строки SVG.
import { ema, rsi, macd, atr } from './indicators.js';

const UP = '#2ea043', DN = '#f85149', BLUE = '#4c8dff', ORANGE = '#f0a030', PURPLE = '#a371f7', GREY = '#8b949e', YEL = '#d29922';
const LC = { g: UP, y: YEL, r: DN };
const r1 = (x) => Number(x.toFixed(1));
const fin = (x) => Number.isFinite(x);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const W = 720, PAD_L = 6, PAD_R = 80;

// Окно показа считается так же, как внутри ideaChart: сколько свечей видно, сдвиг от последней и место справа под сценарий.
export function viewOf(total, show = 80, offset = 0, future = 26) {
  const sh = Math.max(5, Math.min(show || 80, total)), off = Math.max(0, Math.min(offset || 0, total - sh)), end = total - off, s0 = end - sh, atEnd = off === 0, fut = atEnd ? future : 0;
  const step = (W - PAD_L - PAD_R) / (sh + fut);
  return { show: sh, offset: off, s0, end, n: sh, atEnd, future: fut, step, xr: W - PAD_R, X: (i) => PAD_L + (i + 0.5) * step };
}

const txt = (x, y, s, { c = 'currentColor', size = 10, a = 'start', b = false, op = 1 } = {}) => `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" text-anchor="${a}" fill="${c}"${b ? ' font-weight="700"' : ''}${op < 1 ? ` opacity="${op}"` : ''}>${esc(s)}</text>`;
const ln = (x1, y1, x2, y2, c, w = 1, dash = '', op = 1) => `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}${op < 1 ? ` opacity="${op}"` : ''}/>`;
const rc = (x, y, w, h, c, op = 1) => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(Math.max(0, w))}" height="${r1(Math.max(0, h))}" fill="${c}" opacity="${op}"/>`;
const svgWrap = (h, body, title) => `<svg viewBox="0 0 ${W} ${h}" width="100%" style="display:block;max-width:${W}px" role="img" aria-label="${esc(title)}" xmlns="http://www.w3.org/2000/svg"><title>${esc(title)}</title>${body}</svg>`;

// Три линии EMA поверх svg из ideaChart. Геометрия берётся из его data-атрибутов (lo, hi, padt, ploth).
export function emaOverlay(svg, cands, view, periods = [20, 50, 200], colors = [BLUE, ORANGE, PURPLE]) {
  const g = (k) => { const m = new RegExp(`data-${k}="([^"]+)"`).exec(svg); return m ? Number(m[1]) : NaN; };
  const lo = g('lo'), hi = g('hi'), padT = g('padt'), plotH = g('ploth');
  if (![lo, hi, padT, plotH].every(fin) || !(hi > lo) || !svg.includes('</svg>')) return svg;
  const closes = cands.map((c) => c.c), Y = (v) => padT + ((hi - v) / (hi - lo)) * plotH, out = [];
  periods.forEach((p, k) => {
    const e = ema(closes, p), pts = [];
    for (let i = view.s0; i < view.end; i++) if (fin(e[i]) && e[i] > lo && e[i] < hi) pts.push(`${r1(view.X(i - view.s0))},${r1(Y(e[i]))}`);
    if (pts.length > 1) out.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${colors[k]}" stroke-width="1.4"/>`);
  });
  out.push(txt(PAD_L + 150, 16, 'EMA 20', { c: BLUE, b: true }), txt(PAD_L + 200, 16, 'EMA 50', { c: ORANGE, b: true }), txt(PAD_L + 252, 16, 'EMA 200', { c: PURPLE, b: true }));
  return svg.replace('</svg>', out.join('') + '</svg>');
}

// Цвет каждого индикатора на каждой свече для заданного направления: те же пороги, что в engine/signal.js (режим «по тренду»).
export function barLights(cands, dir, over = 70) {
  const d = dir === 'short' ? -1 : 1, c = cands.map((x) => x.c), e1 = ema(c, 20), e2 = ema(c, 50), e3 = ema(c, 200), M = macd(c), R = rsi(c, 14);
  return c.map((px, i) => {
    let em = null, mc = null, rs = null;
    if (fin(e1[i]) && fin(e2[i])) em = px * d > e1[i] * d && e1[i] * d > e2[i] * d && (fin(e3[i]) ? e2[i] * d >= e3[i] * d : true) ? (fin(e3[i]) ? 'g' : 'y') : px * d > e2[i] * d ? 'y' : 'r';
    const h = M.hist[i], p = M.hist[i - 1];
    if (fin(h) && fin(p)) mc = h * d < 0 ? 'r' : h * d > 0 && (h - p) * d > 0 ? 'g' : 'y';
    if (fin(R[i])) { const v = d === 1 ? R[i] : 100 - R[i]; rs = v >= 45 && v <= 65 ? 'g' : (v > 65 && v <= over) || (v >= 40 && v < 45) ? 'y' : 'r'; }
    const all = [em, mc, rs], overall = all.some((x) => x === null) ? null : all.every((x) => x === 'g') ? 'g' : all.some((x) => x === 'r') ? 'r' : 'y';
    return { ema: em, macd: mc, rsi: rs, overall };
  });
}

// Нижние панели. kind: vol, rsi, macd, atr, lights. o: { dir, over }.
export function paneSvg(kind, cands, view, o = {}) {
  const hgt = { vol: 78, rsi: 92, macd: 96, atr: 70, lights: 78 }[kind];
  if (!hgt || cands.length < 3) return '';
  const top = 18, h = hgt - top - 6, out = [rc(PAD_L, top, view.xr - PAD_L, h, 'currentColor', 0.05)], bw = Math.max(1.2, Math.min(8, view.step * 0.62));
  const idx = []; for (let i = view.s0; i < view.end; i++) idx.push(i);
  const poly = (arr, col, Y, w = 1.4) => { const pts = idx.filter((i) => fin(arr[i])).map((i) => `${r1(view.X(i - view.s0))},${r1(Y(arr[i]))}`); return pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="${w}"/>` : ''; };
  const d = o.dir === 'short' ? 'short' : 'long';
  if (kind === 'vol') {
    const v = cands.map((x) => +x.v), has = v.some((x) => x > 0);
    if (!has) return svgWrap(hgt, out.join('') + txt(PAD_L + 6, top + 16, 'Объёма нет в данных (например, валюта): проверка объёма не применяется', { op: 0.7 }) + txt(PAD_L, 12, 'Объём', { b: true }), 'Объём');
    const avg = v.map((_, i) => (i < 20 ? NaN : v.slice(i - 20, i).reduce((s, x) => s + (fin(x) ? x : 0), 0) / 20)), ratio = v.map((x, i) => (fin(avg[i]) && avg[i] > 0 ? x / avg[i] : NaN));
    const mx = Math.max(...idx.map((i) => v[i] || 0), 1) * 1.1, Y = (x) => top + h - (x / mx) * h;
    idx.forEach((i) => { const r = ratio[i], col = !fin(r) ? GREY : r >= 1 ? UP : r >= 0.5 ? GREY : DN; out.push(rc(view.X(i - view.s0) - bw / 2, Y(v[i] || 0), bw, top + h - Y(v[i] || 0), col, 0.75)); });
    out.push(poly(avg, ORANGE, Y, 1.3));
    const li = view.end - 2, lr = ratio[li];
    out.push(txt(PAD_L, 12, 'Объём', { b: true }), txt(PAD_L + 44, 12, 'зелёный: выше среднего, серый: норма, красный: ниже 0,5 от среднего; оранжевая: среднее за 20 свечей', { op: 0.65, size: 9 }));
    if (fin(lr)) out.push(txt(view.xr + 4, top + 12, `×${lr.toFixed(2).replace('.', ',')}`, { b: true, c: lr < 0.5 ? DN : lr >= 1 ? UP : 'currentColor' }), txt(view.xr + 4, top + 24, 'к среднему', { op: 0.6, size: 9 }));
  } else if (kind === 'rsi') {
    const R = rsi(cands.map((x) => x.c), 14), Y = (x) => top + ((100 - x) / 100) * h, over = o.over || 70;
    const band = (a, b, col, op) => rc(PAD_L, Y(b), view.xr - PAD_L, Y(a) - Y(b), col, op);
    out.push(band(0, 40, DN, 0.1), band(40, 45, YEL, 0.14), band(45, 65, UP, 0.14), band(65, over, YEL, 0.14), band(over, 100, DN, 0.1), poly(R, BLUE, Y, 1.5));
    [45, 65, over].forEach((x) => out.push(ln(PAD_L, Y(x), view.xr, Y(x), 'currentColor', 1, '3 3', 0.3), txt(view.xr + 4, Y(x) + 3, String(x), { op: 0.6 })));
    const lastR = R[view.end - 1];
    out.push(txt(PAD_L, 12, 'RSI 14', { b: true }), txt(PAD_L + 50, 12, `для Long зелёная зона 45–65, перегрев выше ${over}${d === 'short' ? '; для Short значение зеркалится (100 − RSI)' : ''}`, { op: 0.65, size: 9 }));
    if (fin(lastR)) out.push(txt(view.xr + 4, top + h + 2, `сейчас ${Math.round(lastR)}`, { b: true }));
  } else if (kind === 'macd') {
    const M = macd(cands.map((x) => x.c)); let mx = 1e-12; idx.forEach((i) => [M.line[i], M.signal[i], M.hist[i]].forEach((x) => { if (fin(x)) mx = Math.max(mx, Math.abs(x)); }));
    const Y = (x) => top + h / 2 - (x / (mx * 1.1)) * (h / 2), dd = d === 'short' ? -1 : 1;
    out.push(ln(PAD_L, Y(0), view.xr, Y(0), 'currentColor', 1, '', 0.35));
    idx.forEach((i) => { const x = M.hist[i], p = M.hist[i - 1]; if (!fin(x)) return; const L = !fin(p) ? 'y' : x * dd < 0 ? 'r' : x * dd > 0 && (x - p) * dd > 0 ? 'g' : 'y'; out.push(rc(view.X(i - view.s0) - bw / 2, Math.min(Y(0), Y(x)), bw, Math.max(1, Math.abs(Y(x) - Y(0))), LC[L], 0.75)); });
    out.push(poly(M.line, BLUE, Y, 1.2), poly(M.signal, ORANGE, Y, 1.2), txt(PAD_L, 12, 'MACD 12 26 9', { b: true }), txt(PAD_L + 78, 12, 'столбики: зелёный: импульс по направлению и растёт, жёлтый: затухает, красный: против', { op: 0.65, size: 9 }));
  } else if (kind === 'atr') {
    const A = atr(cands.map((x) => x.h), cands.map((x) => x.l), cands.map((x) => x.c), 14), pct = A.map((a, i) => (fin(a) ? (a / cands[i].c) * 100 : NaN)), vs = idx.map((i) => pct[i]).filter(fin);
    if (vs.length < 2) return '';
    const lo = Math.min(...vs) * 0.9, hi = Math.max(...vs) * 1.1, Y = (x) => top + h - ((x - lo) / (hi - lo || 1)) * h;
    out.push(poly(pct, PURPLE, Y, 1.5), txt(PAD_L, 12, 'ATR 14 в % от цены', { b: true }), txt(PAD_L + 118, 12, 'чем выше линия, тем шире нужен стоп и тем меньше объём позиции', { op: 0.65, size: 9 }));
    const lastP = pct[view.end - 1]; if (fin(lastP)) out.push(txt(view.xr + 4, top + 12, `${lastP.toFixed(2).replace('.', ',')} %`, { b: true }));
  } else {
    const L = barLights(cands, d, o.over || 70), rows = [['EMA', 'ema'], ['MACD', 'macd'], ['RSI', 'rsi'], ['Итог', 'overall']], rh = (h - 4) / rows.length;
    rows.forEach(([name, key], r) => {
      out.push(txt(view.xr + 4, top + 2 + r * rh + rh * 0.75, name, { b: key === 'overall', size: 9 }));
      idx.forEach((i) => { const x = L[i] && L[i][key]; if (x) out.push(rc(view.X(i - view.s0) - view.step / 2, top + 2 + r * rh, view.step + 0.3, rh - 2, LC[x], key === 'overall' ? 0.95 : 0.8)); });
    });
    out.push(txt(PAD_L, 12, `Светофор по каждой свече (${d === 'short' ? 'Short' : 'Long'})`, { b: true }), txt(PAD_L + 190, 12, 'Итог зелёный, когда EMA, MACD и RSI зелёные одновременно: так отбираются активы', { op: 0.65, size: 9 }));
  }
  const title = { vol: 'Объём', rsi: 'RSI', macd: 'MACD', atr: 'ATR', lights: 'Светофор по свечам' }[kind];
  return svgWrap(hgt, out.join(''), title);
}
