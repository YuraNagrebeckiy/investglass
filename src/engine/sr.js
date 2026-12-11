// Уровни поддержки и сопротивления по локальным экстремумам: близкие экстремумы объединяются, чем чаще цена отскакивала от уровня, тем он важнее.
// Чистые функции без обращения к странице.
export function atrOf(cs, n = 14) {
  if (!cs || cs.length < 2) return NaN;
  const tr = cs.map((c, i) => (i ? Math.max(c.h - c.l, Math.abs(c.h - cs[i - 1].c), Math.abs(c.l - cs[i - 1].c)) : c.h - c.l)).slice(-n);
  return tr.reduce((s, x) => s + x, 0) / tr.length;
}

export function levelsFrom(cs, { win = 4, tolK = 0.6, maxPerSide = 3, reach = 10 } = {}) {
  const out = { supports: [], resistances: [] };
  if (!cs || cs.length < win * 2 + 3) return out;
  const px = cs[cs.length - 1].c, atr = atrOf(cs), tol = Math.max(tolK * (atr > 0 ? atr : 0), px * 0.002), pts = [];
  for (let i = win; i < cs.length - win; i++) {
    let hi = true, lo = true;
    for (let k = i - win; k <= i + win; k++) { if (cs[k].h > cs[i].h) hi = false; if (cs[k].l < cs[i].l) lo = false; }
    if (hi) pts.push(cs[i].h);
    if (lo) pts.push(cs[i].l);
  }
  pts.sort((a, b) => a - b);
  const groups = [];
  for (const p of pts) { const g = groups[groups.length - 1]; if (g && p - g.max <= tol) { g.sum += p; g.n++; g.max = p; } else groups.push({ sum: p, n: 1, max: p }); }
  const levels = groups.map((g) => ({ p: g.sum / g.n, n: g.n })).filter((l) => Math.abs(l.p - px) <= reach * (atr > 0 ? atr : px * 0.02) && Math.abs(l.p - px) > tol * 0.5);
  const pick = (side) => {
    const near = levels.filter((l) => (side === 'sup' ? l.p < px : l.p > px)).sort((a, b) => Math.abs(a.p - px) - Math.abs(b.p - px));
    const strong = near.filter((l) => l.n >= 2), weak = near.filter((l) => l.n < 2);
    return [...strong, ...weak].slice(0, maxPerSide).sort((a, b) => Math.abs(a.p - px) - Math.abs(b.p - px));
  };
  out.supports = pick('sup'); out.resistances = pick('res');
  return out;
}
