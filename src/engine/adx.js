// ADX по Уайлдеру (период n): сила тренда без направления плюс +DI и −DI для направления. Чистая функция, существующие индикаторы не затронуты.
export function adx(h, l, c, n = 14) {
  const len = c.length, nan = () => new Array(len).fill(NaN), out = { adx: nan(), pdi: nan(), mdi: nan() };
  if (len < 2 * n + 1) return out;
  const tr = [], pdm = [], mdm = [];
  for (let i = 1; i < len; i++) {
    const up = h[i] - h[i - 1], dn = l[i - 1] - l[i];
    pdm.push(up > dn && up > 0 ? up : 0); mdm.push(dn > up && dn > 0 ? dn : 0);
    tr.push(Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])));
  }
  let sT = 0, sP = 0, sM = 0;
  for (let k = 0; k < n; k++) { sT += tr[k]; sP += pdm[k]; sM += mdm[k]; }
  const dx = [];
  const put = (i) => {
    const p = sT > 0 ? (100 * sP) / sT : 0, m = sT > 0 ? (100 * sM) / sT : 0;
    out.pdi[i] = p; out.mdi[i] = m; dx[i] = p + m > 0 ? (100 * Math.abs(p - m)) / (p + m) : 0;
  };
  put(n);
  for (let i = n + 1; i < len; i++) {
    sT = sT - sT / n + tr[i - 1]; sP = sP - sP / n + pdm[i - 1]; sM = sM - sM / n + mdm[i - 1];
    put(i);
  }
  let a = 0;
  for (let i = n; i < 2 * n; i++) a += dx[i];
  a /= n; out.adx[2 * n - 1] = a;
  for (let i = 2 * n; i < len; i++) { a = (a * (n - 1) + dx[i]) / n; out.adx[i] = a; }
  return out;
}
export function adxLast(cs, n = 14) {
  if (!Array.isArray(cs) || cs.length < 2 * n + 1) return null;
  const r = adx(cs.map((x) => x.h), cs.map((x) => x.l), cs.map((x) => x.c), n), i = cs.length - 1;
  return Number.isFinite(r.adx[i]) ? { adx: r.adx[i], pdi: r.pdi[i], mdi: r.mdi[i] } : null;
}
