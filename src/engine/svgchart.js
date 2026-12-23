// Рисование свечных графиков в виде SVG без библиотек: цена со свечами, скользящие средние, уровни сделки, подсветка свечных фигур,
// панели RSI и MACD, а также учебные примеры свечных фигур. Чистые функции: на входе массивы свечей, на выходе строка SVG.
const UP = '#2ea043', DN = '#f85149', BLUE = '#4c8dff', ORANGE = '#f0a030', GOLD = '#f2c94c';
// Цвета скользящих средних по порядку периодов: первые два прежние (синий, оранжевый), третий и четвёртый добавлены для горизонтов с EMA 50 и 200.
export const EMA_COLORS = [BLUE, ORANGE, '#b36bff', '#2dc7c0'];
let clipSeq = 0;

export function ema(values, n) {
  const k = 2 / (n + 1), out = new Array(values.length).fill(null);
  if (values.length < n) return out;
  let e = values.slice(0, n).reduce((s, v) => s + v, 0) / n; out[n - 1] = e;
  for (let i = n; i < values.length; i++) { e = values[i] * k + e * (1 - k); out[i] = e; }
  return out;
}

export function rsi(values, n = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = values[i] - values[i - 1]; if (d >= 0) g += d; else l -= d; }
  g /= n; l /= n;
  const val = () => (g === 0 && l === 0 ? 50 : l === 0 ? 100 : 100 - 100 / (1 + g / l));
  out[n] = val();
  for (let i = n + 1; i < values.length; i++) { const d = values[i] - values[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; out[i] = val(); }
  return out;
}

export function macd(values, a = 12, b = 26, s = 9) {
  const ea = ema(values, a), eb = ema(values, b), line = values.map((_, i) => (ea[i] !== null && eb[i] !== null ? ea[i] - eb[i] : null));
  const first = line.findIndex((x) => x !== null), sig = new Array(values.length).fill(null);
  if (first >= 0) { const part = ema(line.slice(first), s); part.forEach((v, i) => { sig[first + i] = v; }); }
  return { line, signal: sig, hist: line.map((v, i) => (v !== null && sig[i] !== null ? v - sig[i] : null)) };
}

const lab = (x) => { const a = Math.abs(x); return a >= 1000 ? x.toFixed(0) : a >= 100 ? x.toFixed(1) : a >= 1 ? x.toFixed(2) : x.toPrecision(3); };
const n2 = (x) => Number(x.toFixed(1));

// o: { candles, show (сколько последних свечей рисовать), w, h, ema: [12, 26], levels: [{ v, label, color }], marks: [{ i0, i1, label }] (индексы в candles),
//      rsi, macd (панели), xlabel (c) => строка, mini (без подписей), title }
// Линии EMA обрезаются по области цены, подпись периодов рисуется в левом верхнем углу (в mini без подписи).
export function candleChart(o) {
  const all = o.candles || [];
  if (all.length < 2) return '';
  const show = Math.min(o.show || all.length, all.length), s0 = all.length - show, cs = all.slice(s0), n = cs.length;
  const mini = !!o.mini, W = o.w || 640, padL = 6, padR = mini ? 6 : 58, padT = mini ? 6 : 10, Hp = o.h || 220, paneH = 64, gap = 12;
  const closes = all.map((c) => c.c);
  const lines = (o.ema || []).map((p, k) => ({ p, v: ema(closes, p).slice(s0), color: EMA_COLORS[k % EMA_COLORS.length] }));
  const levels = (o.levels || []).filter((l) => Number.isFinite(l.v));
  let lo = Math.min(...cs.map((c) => c.l)), hi = Math.max(...cs.map((c) => c.h));
  levels.forEach((l) => { lo = Math.min(lo, l.v); hi = Math.max(hi, l.v); });
  if (!(hi > lo)) { hi = lo + 1; }
  const m = (hi - lo) * 0.05; lo -= m; hi += m;
  const panes = [o.rsi && !mini ? 'rsi' : null, o.macd && !mini ? 'macd' : null].filter(Boolean);
  const axisH = mini ? 4 : 18, H = padT + Hp + axisH + panes.length * (paneH + gap);
  const step = (W - padL - padR) / n, X = (i) => padL + (i + 0.5) * step, Y = (v) => padT + ((hi - v) / (hi - lo)) * Hp, bw = Math.max(1.5, Math.min(14, step * 0.62));
  const out = [], cid = 'cc' + (++clipSeq);
  if (lines.length) out.push(`<defs><clipPath id="${cid}"><rect x="${padL}" y="${padT}" width="${n2(W - padL - padR)}" height="${Hp}"/></clipPath></defs>`);
  const grid = mini ? [] : [0.2, 0.4, 0.6, 0.8].map((f) => lo + (hi - lo) * f);
  grid.forEach((v) => out.push(`<line x1="${padL}" x2="${W - padR}" y1="${n2(Y(v))}" y2="${n2(Y(v))}" stroke="currentColor" opacity=".12"/><text x="${W - padR + 4}" y="${n2(Y(v)) + 3}" font-size="10" fill="currentColor" opacity=".6">${lab(v)}</text>`));
  (o.marks || []).forEach((mk, idx) => {
    const a = mk.i0 - s0, b = mk.i1 - s0; if (b < 0 || a >= n) return;
    const a2 = Math.max(0, a), x = X(a2) - step / 2, w = (Math.min(n - 1, b) - a2 + 1) * step;
    out.push(`<rect x="${n2(x)}" y="${padT}" width="${n2(w)}" height="${Hp}" fill="${GOLD}" opacity=".2" rx="3"/>`);
    if (mk.label && !mini) out.push(`<text x="${n2(Math.min(Math.max(x + w / 2, 40), W - padR - 40))}" y="${padT + 10 + (idx % 3) * 11}" font-size="10" text-anchor="middle" fill="currentColor">${mk.label}</text>`);
  });
  cs.forEach((c, i) => {
    const up = c.c >= c.o, col = up ? UP : DN, yo = Y(c.o), yc = Y(c.c), top = Math.min(yo, yc), bh = Math.max(1, Math.abs(yo - yc));
    out.push(`<line x1="${n2(X(i))}" x2="${n2(X(i))}" y1="${n2(Y(c.h))}" y2="${n2(Y(c.l))}" stroke="${col}" stroke-width="1.2"/><rect x="${n2(X(i) - bw / 2)}" y="${n2(top)}" width="${n2(bw)}" height="${n2(bh)}" fill="${col}"/>`);
  });
  lines.forEach((ln) => {
    const pts = ln.v.map((v, i) => (v === null ? null : `${n2(X(i))},${n2(Y(v))}`)).filter(Boolean);
    if (pts.length > 1) out.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${ln.color}" stroke-width="1.4" clip-path="url(#${cid})"/>`);
  });
  if (!mini && lines.length) out.push(`<text x="${padL + 4}" y="${padT + 11}" font-size="10" font-weight="600">${lines.map((ln, k) => `<tspan fill="${ln.color}"${k ? ' dx="8"' : ''}>EMA ${ln.p}</tspan>`).join('')}</text>`);
  levels.forEach((l) => {
    out.push(`<line x1="${padL}" x2="${W - padR}" y1="${n2(Y(l.v))}" y2="${n2(Y(l.v))}" stroke="${l.color}" stroke-width="1.2" stroke-dasharray="5 4"/>`);
    if (!mini) out.push(`<text x="${W - padR + 4}" y="${n2(Y(l.v)) + 3}" font-size="10" font-weight="600" fill="${l.color}">${l.label} ${lab(l.v)}</text>`);
  });
  if (!mini && o.xlabel) [0, Math.floor((n - 1) / 2), n - 1].forEach((i, k) => out.push(`<text x="${n2(X(i))}" y="${padT + Hp + 13}" font-size="10" text-anchor="${k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}" fill="currentColor" opacity=".6">${o.xlabel(cs[i])}</text>`));
  let y0 = padT + Hp + axisH + gap;
  panes.forEach((p) => {
    const seg = (arr) => arr.slice(s0);
    out.push(`<rect x="${padL}" y="${y0}" width="${W - padL - padR}" height="${paneH}" fill="currentColor" opacity=".05"/>`);
    if (p === 'rsi') {
      const r = seg(rsi(closes)), Y2 = (v) => y0 + ((100 - v) / 100) * paneH;
      [30, 70].forEach((v) => out.push(`<line x1="${padL}" x2="${W - padR}" y1="${n2(Y2(v))}" y2="${n2(Y2(v))}" stroke="currentColor" opacity=".3" stroke-dasharray="3 3"/><text x="${W - padR + 4}" y="${n2(Y2(v)) + 3}" font-size="10" fill="currentColor" opacity=".6">${v}</text>`));
      const pts = r.map((v, i) => (v === null ? null : `${n2(X(i))},${n2(Y2(v))}`)).filter(Boolean);
      if (pts.length > 1) out.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${BLUE}" stroke-width="1.4"/>`);
      const last = [...r].reverse().find((v) => v !== null);
      out.push(`<text x="${padL + 4}" y="${y0 + 11}" font-size="10" fill="currentColor">RSI 14${last !== undefined ? ': ' + Math.round(last) : ''}</text>`);
    } else {
      const M = macd(closes), L = seg(M.line), S = seg(M.signal), Hs = seg(M.hist);
      const mx = Math.max(1e-9, ...[...L, ...S, ...Hs].filter((v) => v !== null).map(Math.abs)), Y2 = (v) => y0 + paneH / 2 - (v / mx) * (paneH / 2 - 3);
      out.push(`<line x1="${padL}" x2="${W - padR}" y1="${n2(Y2(0))}" y2="${n2(Y2(0))}" stroke="currentColor" opacity=".3"/>`);
      Hs.forEach((v, i) => { if (v !== null) out.push(`<rect x="${n2(X(i) - bw / 2)}" y="${n2(Math.min(Y2(0), Y2(v)))}" width="${n2(bw)}" height="${n2(Math.max(1, Math.abs(Y2(v) - Y2(0))))}" fill="${v >= 0 ? UP : DN}" opacity=".55"/>`); });
      [[L, BLUE], [S, ORANGE]].forEach(([arr, col]) => { const pts = arr.map((v, i) => (v === null ? null : `${n2(X(i))},${n2(Y2(v))}`)).filter(Boolean); if (pts.length > 1) out.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="1.2"/>`); });
      out.push(`<text x="${padL + 4}" y="${y0 + 11}" font-size="10" fill="currentColor">MACD 12 26 9</text>`);
    }
    y0 += paneH + gap;
  });
  const title = String(o.title || 'Свечной график').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  return `<svg viewBox="0 0 ${W} ${n2(H)}" width="100%" style="display:block;max-width:${W}px" role="img" aria-label="${title}" xmlns="http://www.w3.org/2000/svg"><title>${title}</title>${out.join('')}</svg>`;
}

// Учебные примеры: [открытие, максимум, минимум, закрытие] в условных ценах.
// Перед фигурой рисуется короткий тренд из семи свечей: D падение до цены end, U рост до цены end.
const run = (dir, end, n = 7, st = 3.5) => Array.from({ length: n }, (_, k) => {
  const c = end - dir * (n - 1 - k) * st, o = c - dir * 2.5;
  return dir < 0 ? [o, o + 1, c - 1, c] : [o, c + 1, o - 1, c];
});
const D = run(-1, 53), U = run(1, 45);
export const EXAMPLES = {
  'Доджи': { pre: U, pat: [[49, 54, 44, 49.3]] },
  'Молот': { pre: D, pat: [[47, 49.2, 40, 48.8]] },
  'Повешенный': { pre: U, pat: [[49, 51.4, 42, 51]] },
  'Падающая звезда': { pre: U, pat: [[51, 59, 49.8, 49.2]] },
  'Перевёрнутый молот': { pre: D, pat: [[48, 57, 47.8, 50]] },
  'Бычий марубозу': { pre: D, pat: [[48, 58.2, 47.8, 58]] },
  'Медвежий марубозу': { pre: U, pat: [[56, 56.2, 44.8, 45]] },
  'Внутренний бар': { pre: U, pat: [[44, 58, 43, 55], [52, 56, 48, 53]] },
  'Бычье поглощение': { pre: D, pat: [[50, 50.5, 46, 46.5], [45.5, 53, 45, 52]] },
  'Медвежье поглощение': { pre: U, pat: [[49, 53.5, 48.5, 53], [54, 54.5, 46, 47]] },
  'Бычье харами': { pre: D, pat: [[58, 58.5, 46, 47], [49, 53, 48.5, 52]] },
  'Медвежье харами': { pre: U, pat: [[46, 56, 45.5, 55], [53, 54, 50, 51]] },
  'Просвет в облаках': { pre: D, pat: [[56, 56.5, 46, 47], [44.5, 54.5, 44, 52]] },
  'Завеса из тёмных облаков': { pre: U, pat: [[46, 56, 45.5, 55], [57, 57.5, 48, 50]] },
  'Пинцет по минимумам': { pre: D, pat: [[52, 52.5, 44, 45], [45, 50, 44, 49]] },
  'Пинцет по максимумам': { pre: U, pat: [[46, 56, 45.5, 55], [55, 56, 49, 50]] },
  'Утренняя звезда': { pre: D, pat: [[56, 56.5, 47, 48], [46, 47, 44.5, 45.5], [46, 56, 45.5, 54.5]] },
  'Вечерняя звезда': { pre: U, pat: [[44, 54, 43.5, 53], [55, 56.5, 54.5, 55.8], [55, 55.5, 44, 46]] },
  'Три белых солдата': { pre: D, pat: [[42, 48, 41.5, 47], [44, 52, 43.5, 51], [47, 56, 46.5, 55]] },
  'Три чёрные вороны': { pre: U, pat: [[56, 56.5, 50, 51], [54, 54.5, 46, 47], [51, 51.5, 42, 43]] },
};

export function exampleCandles(name) {
  const e = EXAMPLES[name]; if (!e) return null;
  const rows = [...e.pre, ...e.pat], candles = rows.map(([o, h, l, c], i) => ({ t: i, o, h, l, c }));
  return { candles, i0: e.pre.length, i1: rows.length - 1 };
}

export function exampleChart(name) {
  const x = exampleCandles(name); if (!x) return '';
  return candleChart({ candles: x.candles, w: 240, h: 110, mini: true, marks: [{ i0: x.i0, i1: x.i1 }], title: 'Пример фигуры: ' + name });
}
