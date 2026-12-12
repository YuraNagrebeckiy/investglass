// История общего капитала для диаграммы в «Кабинете»: точки [время, стоимость портфеля, вложено извне].
// Точка пишется автоматически раз в 30 минут (цены и курсы всё равно обновляются не чаще), после каждой операции и по кнопке «Обновить сейчас».
// Внутри окна в 20 секунд последняя точка заменяется, история ужимается до 800 точек.
// Начало истории привязано к стартовой операции кабинета: «Начать с нуля» обнуляет и диаграмму.
export const MAX_PTS = 800, MIN_GAP = 20000, AUTO_MS = 30 * 60 * 1000;
const r2 = (x) => Math.round(x * 100) / 100;

export function addPoint(h, t, v, ext, start) {
  if (!Number.isFinite(v) || !Number.isFinite(t)) return h || { start, pts: [] };
  const n = h && h.start === start && Array.isArray(h.pts) ? { start, pts: h.pts.slice() } : { start, pts: [] };
  const last = n.pts[n.pts.length - 1];
  if (last && t - last[0] < MIN_GAP) n.pts[n.pts.length - 1] = [last[0], r2(v), r2(ext)];
  else n.pts.push([t, r2(v), r2(ext)]);
  while (n.pts.length > MAX_PTS) {
    const half = Math.floor(n.pts.length / 2);
    n.pts = n.pts.filter((_, i) => i >= half || i % 2 === 0);
  }
  return n;
}

// Пора ли писать плановую точку: истории нет или с последней точки прошло не меньше интервала.
export const due = (h, now, ms = AUTO_MS) => !h || !h.pts || !h.pts.length || now - h.pts[h.pts.length - 1][0] >= ms;

export const RANGES = { '1h': 3600e3, '1d': 86400e3, '7d': 7 * 86400e3, all: Infinity };
export const slice = (pts, range, now) => (RANGES[range] === Infinity ? pts : pts.filter((p) => p[0] >= now - RANGES[range]));

export function stats(pts) {
  if (!pts.length) return null;
  const first = pts[0][1], last = pts[pts.length - 1][1], vals = pts.map((p) => p[1]);
  return { first, last, min: Math.min(...vals), max: Math.max(...vals), change: r2(last - first), pct: first ? r2(((last - first) / first) * 100) : 0 };
}

// Координаты линии капитала и линии «вложено извне» для SVG размера w на h.
export function chartModel(pts, w = 640, h = 200, pad = 28) {
  if (pts.length < 2) return null;
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0], all = pts.flatMap((p) => [p[1], p[2]]);
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const X = (t) => pad + ((w - 2 * pad) * (t - t0)) / (t1 - t0 || 1), Y = (v) => h - pad - ((h - 2 * pad) * (v - lo)) / (hi - lo);
  const line = (i) => pts.map((p, k) => `${k ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[i]).toFixed(1)}`).join('');
  return { total: line(1), external: line(2), lo, hi, t0, t1 };
}
