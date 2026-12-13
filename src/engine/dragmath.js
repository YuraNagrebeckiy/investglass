// Математика перетаскивания уровней на графике идеи (SVG): перевод между ценой и координатой по параметрам, которые график кладёт в атрибуты data-*.
export function geoFrom(ds) {
  const g = { lo: +ds.lo, hi: +ds.hi, padT: +ds.padt, plotH: +ds.ploth, w: +ds.w, h: +ds.h, xr: +ds.xr, entry: +ds.entry, stop: +ds.stop, tp: +ds.tp, dir: ds.dir === 'short' ? 'short' : 'long' };
  return [g.lo, g.hi, g.padT, g.plotH, g.h].every(Number.isFinite) && g.hi > g.lo && g.plotH > 0 && g.h > 0 ? g : null;
}
export const yOf = (g, p) => g.padT + ((g.hi - p) / (g.hi - g.lo)) * g.plotH;
export const priceAt = (g, y) => Math.max(g.lo, Math.min(g.hi, g.hi - ((y - g.padT) / g.plotH) * (g.hi - g.lo)));
// Координата указателя на экране в координаты SVG по вертикали (svg масштабируется по ширине).
export const svgY = (rect, g, clientY) => (rect.height > 0 ? ((clientY - rect.top) * g.h) / rect.height : NaN);
// Какой уровень (stop или tp) лежит ближе всего к точке y в пределах radius, иначе null.
export function nearest(g, y, levels, radius = 12) {
  let best = null;
  for (const [kind, p] of Object.entries(levels)) {
    if (!Number.isFinite(p)) continue;
    const d = Math.abs(yOf(g, p) - y);
    if (d <= radius && (!best || d < best.d)) best = { kind, d };
  }
  return best ? best.kind : null;
}
