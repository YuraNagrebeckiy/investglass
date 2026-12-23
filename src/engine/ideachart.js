// График идеи: свечи, скользящие средние, уровни поддержки и сопротивления, вход, стоп, тейк, зоны прибыли и риска и предполагаемое движение цены.
// Рисуется как SVG, листается и масштабируется снаружи через параметры show и offset. Предполагаемое движение это сценарий идеи, а не прогноз.
// Слои включаются галочками (engine/layers.js): вход, стоп, тейк, уровни, EMA и структура рынка (свинги, BOS и CHoCH, order block, fair value gap).
import { ema, EMA_COLORS } from './svgchart.js';
import { getLayers, layersFor, COLORS } from './layers.js';
const UP = '#2ea043', DN = '#f85149', GREY = '#8b949e';
let clipSeq = 0;
const lab = (x) => { const a = Math.abs(x); return a >= 1000 ? x.toFixed(0) : a >= 100 ? x.toFixed(1) : a >= 1 ? x.toFixed(2) : x.toPrecision(3); };
const r1 = (x) => Number(x.toFixed(1));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LV_LAYER = { 'Вход': 'entry', 'Стоп': 'stop', 'Тейк': 'tp' };

// o: { candles, dir: 'long'|'short', entry, stop, tp, sr: { supports: [{p}], resistances: [{p}] }, show, offset, future, ema: [12, 26], w, h, xlabel, title, layers, struct, reco: { stop, tp } }
// reco: рекомендованные приложением стоп и тейк, если вы поставили свои: рекомендация рисуется бледной линией, ваши уровни остаются основными.
// layers: какие слои рисовать (по умолчанию сохранённый выбор), struct: готовые структурные слои (по умолчанию считаются по свечам).
// EMA: до четырёх линий разных цветов (EMA_COLORS), обрезаются по области графика, периоды подписаны справа вверху.
export function ideaChart(o) {
  const all = o.candles || [];
  if (all.length < 2) return '';
  const L = { ...getLayers(), ...(o.layers || {}) };
  const show = Math.max(5, Math.min(o.show || 80, all.length)), offset = Math.max(0, Math.min(o.offset || 0, all.length - show));
  const end = all.length - offset, s0 = end - show, cs = all.slice(s0, end), n = cs.length, atEnd = offset === 0;
  const W = o.w || 720, H = o.h || 340, padL = 6, padR = 80, padT = 26, padB = 20, plotH = H - padT - padB;
  const future = atEnd ? Math.max(0, o.future ?? 26) : 0, slots = n + future, step = (W - padL - padR) / slots;
  const X = (i) => padL + (i + 0.5) * step, long = o.dir !== 'short', col = long ? UP : DN;
  const lv = [['Вход', o.entry, GREY], ['Стоп', o.stop, DN], ['Тейк', o.tp, UP]].filter((x) => Number.isFinite(x[1]));
  const lvShown = lv.filter((x) => L[LV_LAYER[x[0]]]);
  const rv = o.reco ? [['Рек. стоп', o.reco.stop, DN, o.stop, 'stop'], ['Рек. тейк', o.reco.tp, UP, o.tp, 'tp']].filter((x) => Number.isFinite(x[1]) && Number.isFinite(x[3]) && Math.abs(x[1] - x[3]) > Math.abs(x[3]) * 1e-9 && L[x[4]]) : [];
  let lo = Math.min(...cs.map((c) => c.l), ...lv.map((x) => x[1]), ...rv.map((x) => x[1])), hi = Math.max(...cs.map((c) => c.h), ...lv.map((x) => x[1]), ...rv.map((x) => x[1]));
  if (!(hi > lo)) hi = lo + 1;
  const span = hi - lo, inView = (p) => p > lo - span * 0.1 && p < hi + span * 0.1;
  const sr = [];
  if (L.sr) {
    ((o.sr && o.sr.supports) || []).forEach((l, i) => inView(l.p) && sr.push({ p: l.p, text: 'П' + (i + 1), color: '#3fb950' }));
    ((o.sr && o.sr.resistances) || []).forEach((l, i) => inView(l.p) && sr.push({ p: l.p, text: 'С' + (i + 1), color: '#e5534b' }));
  }
  const m = span * 0.06; lo -= m; hi += m;
  const Y = (v) => padT + ((hi - v) / (hi - lo)) * plotH, bw = Math.max(1.5, Math.min(12, step * 0.6)), xr = W - padR, out = [];
  const cid = 'ic' + (++clipSeq);
  [0.2, 0.4, 0.6, 0.8].forEach((f) => { const v = lo + (hi - lo) * f; out.push(`<line x1="${padL}" x2="${xr}" y1="${r1(Y(v))}" y2="${r1(Y(v))}" stroke="currentColor" opacity=".1"/>`); });
  const lx = X(n - 1);
  if (atEnd && Number.isFinite(o.entry) && Number.isFinite(o.tp) && Number.isFinite(o.stop)) {
    if (L.tp) out.push(`<rect x="${r1(lx)}" y="${r1(Math.min(Y(o.entry), Y(o.tp)))}" width="${r1(xr - lx)}" height="${r1(Math.abs(Y(o.tp) - Y(o.entry)))}" fill="${UP}" opacity=".13"/>`);
    if (L.stop) out.push(`<rect x="${r1(lx)}" y="${r1(Math.min(Y(o.entry), Y(o.stop)))}" width="${r1(xr - lx)}" height="${r1(Math.abs(Y(o.stop) - Y(o.entry)))}" fill="${DN}" opacity=".13"/>`);
  }
  sr.forEach((l) => out.push(`<line x1="${padL}" x2="${xr}" y1="${r1(Y(l.p))}" y2="${r1(Y(l.p))}" stroke="${l.color}" stroke-width="1" stroke-dasharray="2 4" opacity=".85"/>`));

  // Структура рынка: зоны рисуются под свечами, свинги и пробои над ними.
  const S = L.swings || L.bos || L.ob || L.fvg ? (o.struct || layersFor(all)) : null;
  const xEnd = atEnd ? xr : X(n - 1) + step / 2, yTop = padT, yBot = padT + plotH;
  const clampY = (v) => Math.max(yTop, Math.min(yBot, Y(v)));
  const zone = (z, i0, color, text, dashed) => {
    if (!(z.hi > lo && z.lo < hi) || i0 >= end) return;
    const x0 = i0 <= s0 ? padL : X(i0 - s0) - step / 2, y0 = clampY(z.hi), y1 = clampY(z.lo);
    out.push(`<rect x="${r1(x0)}" y="${r1(y0)}" width="${r1(Math.max(2, xEnd - x0))}" height="${r1(Math.max(1.5, y1 - y0))}" fill="${color}" opacity=".16" stroke="${color}" stroke-width="1"${dashed ? ' stroke-dasharray="4 3"' : ''}/>`);
    out.push(`<text x="${r1(x0 + 3)}" y="${r1(y0 + 10)}" font-size="9" font-weight="600" fill="${color}">${esc(text)}</text>`);
  };
  if (S && L.ob) S.obs.filter((z) => z.i < end).slice(-4).forEach((z) => zone(z, z.i, COLORS.ob, 'OB ' + (z.dir === 1 ? '▲' : '▼'), z.state === 'tested'));
  if (S && L.fvg) S.fvgs.filter((z) => z.i < end).slice(-4).forEach((z) => zone(z, z.i - 2, COLORS.fvg, 'FVG ' + (z.dir === 1 ? '▲' : '▼'), z.state === 'partial'));

  cs.forEach((c, i) => {
    const up = c.c >= c.o, k = up ? UP : DN, top = Math.min(Y(c.o), Y(c.c)), bh = Math.max(1, Math.abs(Y(c.o) - Y(c.c)));
    out.push(`<line x1="${r1(X(i))}" x2="${r1(X(i))}" y1="${r1(Y(c.h))}" y2="${r1(Y(c.l))}" stroke="${k}" stroke-width="1.2"/><rect x="${r1(X(i) - bw / 2)}" y="${r1(top)}" width="${r1(bw)}" height="${r1(bh)}" fill="${k}"/>`);
  });
  const closes = all.map((c) => c.c), emas = L.ema ? o.ema || [] : [], emaCol = (k) => EMA_COLORS[k % EMA_COLORS.length];
  if (emas.length) out.push(`<defs><clipPath id="${cid}"><rect x="${padL}" y="${padT}" width="${r1(xr - padL)}" height="${r1(plotH)}"/></clipPath></defs>`);
  emas.forEach((p, k) => {
    const v = ema(closes, p).slice(s0, end), pts = v.map((y, i) => (y === null ? null : `${r1(X(i))},${r1(Y(y))}`)).filter(Boolean);
    if (pts.length > 1) out.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${emaCol(k)}" stroke-width="1.3" clip-path="url(#${cid})"/>`);
  });
  if (S && L.bos) {
    S.events.filter((e) => e.i >= s0 && e.i < end).slice(-8).forEach((e) => {
      const y = Y(e.level); if (y < yTop || y > yBot) return;
      const xa = X(Math.max(0, e.swingIdx - s0)), xb = X(e.i - s0), c = e.type === 'CHOCH' ? COLORS.choch : e.dir === 1 ? UP : DN;
      out.push(`<line x1="${r1(xa)}" x2="${r1(xb)}" y1="${r1(y)}" y2="${r1(y)}" stroke="${c}" stroke-width="1.3" stroke-dasharray="5 3"/>`);
      out.push(`<text x="${r1((xa + xb) / 2)}" y="${r1(e.dir === 1 ? y - 3 : y + 10)}" font-size="9" font-weight="600" text-anchor="middle" fill="${c}">${e.type === 'CHOCH' ? 'CHoCH' : 'BOS'}</text>`);
    });
  }
  if (S && L.swings) {
    S.swings.filter((s) => s.i >= s0 && s.i < end).slice(-40).forEach((s) => {
      const x = X(s.i - s0);
      if (s.type === 'H') { const y = Y(s.price) - 3; out.push(`<polygon points="${r1(x - 3.5)},${r1(y - 5)} ${r1(x + 3.5)},${r1(y - 5)} ${r1(x)},${r1(y)}" fill="${GREY}"/>`); }
      else { const y = Y(s.price) + 3; out.push(`<polygon points="${r1(x - 3.5)},${r1(y + 5)} ${r1(x + 3.5)},${r1(y + 5)} ${r1(x)},${r1(y)}" fill="${GREY}"/>`); }
    });
  }
  lvShown.forEach(([, v, c]) => out.push(`<line x1="${padL}" x2="${xr}" y1="${r1(Y(v))}" y2="${r1(Y(v))}" stroke="${c}" stroke-width="1.3" stroke-dasharray="6 4"/>`));
  rv.forEach(([, v, c]) => out.push(`<line x1="${padL}" x2="${xr}" y1="${r1(Y(v))}" y2="${r1(Y(v))}" stroke="${c}" stroke-width="1" stroke-dasharray="2 4" opacity=".5"/>`));
  if (atEnd && Number.isFinite(o.tp)) {
    const ex = xr - 6, y0 = Y(cs[n - 1].c), y1 = Y(o.tp), ang = Math.atan2(y1 - y0, ex - lx), ah = 7;
    if (L.tp) {
      out.push(`<line x1="${r1(lx)}" y1="${r1(y0)}" x2="${r1(ex)}" y2="${r1(y1)}" stroke="${col}" stroke-width="2" stroke-dasharray="7 5"/>`);
      out.push(`<polygon points="${r1(ex)},${r1(y1)} ${r1(ex - ah * Math.cos(ang - 0.45))},${r1(y1 - ah * Math.sin(ang - 0.45))} ${r1(ex - ah * Math.cos(ang + 0.45))},${r1(y1 - ah * Math.sin(ang + 0.45))}" fill="${col}"/>`);
      out.push(`<circle cx="${r1(ex)}" cy="${r1(Y(o.tp))}" r="4.5" fill="${UP}"/>`);
      out.push(`<text x="${r1(lx + (xr - lx) / 2)}" y="${r1(Math.min(Y(o.tp), Y(o.entry)) + 12)}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".7">сценарий идеи</text>`);
    }
    if (L.stop && Number.isFinite(o.stop)) {
      out.push(`<line x1="${r1(lx)}" y1="${r1(y0)}" x2="${r1(ex)}" y2="${r1(Y(o.stop))}" stroke="${long ? DN : UP}" stroke-width="1.2" stroke-dasharray="3 5" opacity=".6"/>`);
      out.push(`<circle cx="${r1(ex)}" cy="${r1(Y(o.stop))}" r="4.5" fill="${DN}"/>`);
    }
    if (L.entry) {
      const c = cs[n - 1], ty = long ? Y(c.l) + 12 : Y(c.h) - 12;
      out.push(long ? `<polygon points="${r1(lx)},${r1(ty - 8)} ${r1(lx - 6)},${r1(ty + 3)} ${r1(lx + 6)},${r1(ty + 3)}" fill="${UP}"/>` : `<polygon points="${r1(lx)},${r1(ty + 8)} ${r1(lx - 6)},${r1(ty - 3)} ${r1(lx + 6)},${r1(ty - 3)}" fill="${DN}"/>`);
      out.push(`<text x="${r1(lx - 8)}" y="${r1(long ? ty + 15 : ty - 12)}" font-size="10" font-weight="600" text-anchor="end" fill="${col}">Вход</text>`);
    }
  }
  const labels = [...lvShown.map(([t, v, c]) => ({ y: Y(v), text: `${t} ${lab(v)}`, color: c, bold: true })), ...rv.map(([t, v, c]) => ({ y: Y(v), text: `${t} ${lab(v)}`, color: c, bold: false })), ...sr.map((l) => ({ y: Y(l.p), text: `${l.text} ${lab(l.p)}`, color: l.color, bold: false }))].sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 11) labels[i].y = labels[i - 1].y + 11;
  labels.forEach((l) => out.push(`<text x="${xr + 4}" y="${r1(l.y + 3)}" font-size="10"${l.bold ? ' font-weight="600"' : ''} fill="${l.color}">${esc(l.text)}</text>`));
  if (o.xlabel) [0, Math.floor((n - 1) / 2), n - 1].forEach((i, k) => out.push(`<text x="${r1(X(i))}" y="${H - 5}" font-size="10" text-anchor="${k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}" fill="currentColor" opacity=".6">${esc(o.xlabel(cs[i]))}</text>`));
  out.push(`<text x="${padL + 4}" y="16" font-size="12" font-weight="700" fill="${col}">${long ? '▲ LONG: ждём роста' : '▼ SHORT: ждём снижения'}</text>`);
  if (emas.length) out.push(`<text x="${W - 4}" y="16" font-size="10" font-weight="600" text-anchor="end">${emas.map((p, k) => `<tspan fill="${emaCol(k)}"${k ? ' dx="7"' : ''}>EMA ${p}</tspan>`).join('')}</text>`);
  const title = esc(o.title || 'График идеи');
  const geo = `data-lo="${lo}" data-hi="${hi}" data-padt="${padT}" data-ploth="${plotH}" data-w="${W}" data-h="${H}" data-xr="${xr}" data-entry="${o.entry}" data-stop="${o.stop}" data-tp="${o.tp}" data-dir="${long ? 'long' : 'short'}"`;
  return `<svg viewBox="0 0 ${W} ${H}" ${geo} width="100%" style="display:block;max-width:${W}px;touch-action:pan-y;user-select:none" role="img" aria-label="${title}" xmlns="http://www.w3.org/2000/svg"><title>${title}</title>${out.join('')}</svg>`;
}
