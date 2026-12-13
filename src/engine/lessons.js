// Наглядные уроки по индикаторам: каждый рисуется на учебных свечах теми же функциями, которыми приложение считает сигналы (engine/indicators.js, engine/structure.js),
// и подписан тем же правилом цвета, что и светофор в анализе. Свечи учебные (придуманные), это не реальные цены и не прогноз.
import { ema, rsi, macd, atr } from './indicators.js';
import { structure, orderBlocks, fairValueGaps, swings } from './structure.js';

const UP = '#2ea043', DN = '#f85149', BLUE = '#4c8dff', ORANGE = '#f0a030', PURPLE = '#a371f7', GREY = '#8b949e', YEL = '#d29922', CY = '#1fb6c9';
const LC = { g: UP, y: YEL, r: DN };
const r1 = (x) => Number(x.toFixed(1));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fin = (x) => Number.isFinite(x);

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// legs: [[свечей, цена к концу участка, шум в процентах, множитель объёма]]
export function sample(start, legs, seed, volBase = 1000) {
  const R = rng(seed), cs = [];
  let p = start;
  for (const [n, target, noise, volK = 1] of legs) {
    const step = (target - p) / n;
    for (let k = 0; k < n; k++) {
      const o = p, c = Math.max(0.01, o + step + (R() - 0.5) * 2 * noise * o / 100);
      const h = Math.max(o, c) + R() * noise * o / 100, l = Math.min(o, c) - R() * noise * o / 100;
      cs.push({ t: cs.length, o, h, l, c, v: volBase * volK * (0.6 + R() * 0.8) });
      p = c;
    }
  }
  return cs;
}

// Параметры учебных рядов подобраны перебором так, чтобы в окне были нужные события (проверяется тестом).
export const SEEDS = { trend: 2, struct: 8, vol: 1 };
const LEGS = {
  trend: [[120, 100, 0.9], [40, 90, 1.1], [60, 120, 1.0], [18, 112, 1.0], [62, 142, 1.0]],
  struct: [[22, 100, 0.6], [14, 88, 0.8], [12, 90, 0.5], [9, 106, 1.4, 2], [8, 101, 0.7], [24, 118, 0.8]],
  vol: [[70, 100, 0.8, 1], [6, 107, 1.3, 3], [20, 109, 0.8, 0.8], [10, 111, 0.8, 0.3]],
};
const data = (k) => sample(100, LEGS[k], SEEDS[k]);

function frame(cs, i0, i1, o = {}) {
  const W = 560, padL = 6, padR = 52, padT = 14, H1 = o.h || 170, subH = o.sub || 0, gap = subH ? 14 : 0, strip = o.strip ? 16 : 0, future = o.future || 0;
  const seg = cs.slice(i0, i1), n = seg.length, step = (W - padL - padR) / (n + future);
  let lo = Math.min(...seg.map((c) => c.l), ...(o.extra || [])), hi = Math.max(...seg.map((c) => c.h), ...(o.extra || []));
  const m = (hi - lo) * 0.07 || 1; lo -= m; hi += m;
  const subTop = padT + H1 + strip + gap, H = subTop + subH + (subH ? 6 : 0) + 18;
  return { W, H, padL, padR, padT, H1, subH, subTop, strip, n, step, i0, i1, lo, hi, xr: W - padR, bw: Math.max(1.5, Math.min(8, step * 0.62)), X: (i) => padL + (i - i0 + 0.5) * step, Y: (v) => padT + ((hi - v) / (hi - lo)) * H1 };
}
const t = (x, y, s, { c = 'currentColor', size = 10, a = 'start', b = false, op = 1 } = {}) => `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" text-anchor="${a}" fill="${c}"${b ? ' font-weight="700"' : ''}${op < 1 ? ` opacity="${op}"` : ''}>${esc(s)}</text>`;
const ln = (x1, y1, x2, y2, c, w = 1.2, dash = '', op = 1) => `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}${op < 1 ? ` opacity="${op}"` : ''}/>`;
const rect = (x, y, w, h, c, op = 0.15, stroke = '', dash = '') => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(Math.max(0, w))}" height="${r1(Math.max(0, h))}" fill="${c}" opacity="${op}"${stroke ? ` stroke="${stroke}" stroke-width="1"` : ''}${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
function candles(f, cs, op = 1) {
  const out = [];
  for (let i = f.i0; i < f.i1; i++) {
    const c = cs[i], col = c.c >= c.o ? UP : DN, top = Math.min(f.Y(c.o), f.Y(c.c)), bh = Math.max(1, Math.abs(f.Y(c.o) - f.Y(c.c)));
    out.push(`<g opacity="${op}">${ln(f.X(i), f.Y(c.h), f.X(i), f.Y(c.l), col, 1.1)}<rect x="${r1(f.X(i) - f.bw / 2)}" y="${r1(top)}" width="${r1(f.bw)}" height="${r1(bh)}" fill="${col}"/></g>`);
  }
  return out.join('');
}
function poly(f, arr, color, w = 1.5, Y = f.Y) {
  const pts = [];
  for (let i = f.i0; i < f.i1; i++) if (fin(arr[i])) pts.push(`${r1(f.X(i))},${r1(Y(arr[i]))}`);
  return pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="${w}"/>` : '';
}
const wrap = (f, body, title) => `<svg viewBox="0 0 ${f.W} ${r1(f.H)}" width="100%" style="display:block;max-width:${f.W}px" role="img" aria-label="${esc(title)}" xmlns="http://www.w3.org/2000/svg"><title>${esc(title)}</title>${body}</svg>`;
const subPane = (f) => rect(f.padL, f.subTop, f.xr - f.padL, f.subH, 'currentColor', 0.05);
const subY = (f, lo, hi) => (v) => f.subTop + ((hi - v) / (hi - lo)) * f.subH;
const grid = (f) => [0.25, 0.5, 0.75].map((q) => ln(f.padL, f.padT + f.H1 * q, f.xr, f.padT + f.H1 * q, 'currentColor', 1, '', 0.08)).join('');

// Правила цвета: те же, что в engine/signal.js (режим «по тренду», Long).
export const emaLight = (px, e1, e2, e3) => (![px, e1, e2, e3].every(fin) ? null : px > e1 && e1 > e2 && e2 >= e3 ? 'g' : px > e2 ? 'y' : 'r');
export const macdLight = (h, p) => (!fin(h) || !fin(p) ? null : h < 0 ? 'r' : h > 0 && h - p > 0 ? 'g' : 'y');
export const rsiLight = (v, over = 70) => (!fin(v) ? null : v >= 45 && v <= 65 ? 'g' : (v > 65 && v <= over) || (v >= 40 && v < 45) ? 'y' : 'r');

function lessonEma() {
  const cs = data('trend'), c = cs.map((x) => x.c), e1 = ema(c, 20), e2 = ema(c, 50), e3 = ema(c, 200), i1 = cs.length, i0 = i1 - 110, f = frame(cs, i0, i1, { strip: true, h: 170 });
  const out = [grid(f), candles(f, cs), poly(f, e3, PURPLE, 1.6), poly(f, e2, ORANGE, 1.6), poly(f, e1, BLUE, 1.6)];
  [['EMA 20', e1, BLUE], ['EMA 50', e2, ORANGE], ['EMA 200', e3, PURPLE]].forEach(([n, a, col], k) => { if (fin(a[i1 - 1])) out.push(t(f.xr + 4, f.Y(a[i1 - 1]) + 3 + (k - 1) * 3, n, { c: col, b: true })); });
  const y = f.padT + f.H1 + 4;
  let firstG = -1;
  for (let i = i0; i < i1; i++) {
    const L = emaLight(c[i], e1[i], e2[i], e3[i]); if (!L) continue;
    out.push(rect(f.X(i) - f.step / 2, y, f.step + 0.2, 10, LC[L], 0.9));
    if (L === 'g' && firstG < 0 && i > i0 + 5) firstG = i;
  }
  out.push(t(f.padL, y + 24, 'Полоса: цвет светофора EMA для Long на каждой свече', { op: 0.7 }));
  if (firstG > 0) out.push(ln(f.X(firstG), f.padT, f.X(firstG), f.padT + f.H1, GREY, 1, '3 3'), t(f.X(firstG) + 4, f.padT + 10, 'линии выстроились: зелёный', { c: UP, b: true }));
  return { svg: wrap(f, out.join(''), 'Урок EMA'), caption: 'Зелёная полоса для Long: цена выше EMA 20, EMA 20 выше EMA 50, EMA 50 не ниже EMA 200. Жёлтая: цена выше EMA 50, но порядок линий нарушен. Красная: цена ниже EMA 50. Для Short всё зеркально. Учебные свечи, не реальные цены.' };
}

function lessonMacd() {
  const cs = data('trend'), c = cs.map((x) => x.c), M = macd(c), i1 = cs.length, i0 = i1 - 90, f = frame(cs, i0, i1, { h: 110, sub: 78 });
  const out = [grid(f), candles(f, cs), poly(f, ema(c, 12), BLUE, 1.2), poly(f, ema(c, 26), ORANGE, 1.2), subPane(f)];
  let mx = 1e-9; for (let i = i0; i < i1; i++) [M.line[i], M.signal[i], M.hist[i]].forEach((v) => { if (fin(v)) mx = Math.max(mx, Math.abs(v)); });
  const Y2 = subY(f, -mx * 1.1, mx * 1.1);
  out.push(ln(f.padL, Y2(0), f.xr, Y2(0), 'currentColor', 1, '', 0.35));
  for (let i = i0; i < i1; i++) { const h = M.hist[i]; if (!fin(h)) continue; const L = macdLight(h, M.hist[i - 1]) || 'y'; out.push(rect(f.X(i) - f.bw / 2, Math.min(Y2(0), Y2(h)), f.bw, Math.max(1, Math.abs(Y2(h) - Y2(0))), LC[L], 0.75)); }
  out.push(poly(f, M.line, BLUE, 1.2, Y2), poly(f, M.signal, ORANGE, 1.2, Y2));
  out.push(t(f.padL + 4, f.subTop + 11, 'MACD 12 26 9: гистограмма, линия (синяя), сигнал (оранжевая)'), t(f.xr + 4, Y2(0) + 3, '0', { op: 0.6 }));
  return { svg: wrap(f, out.join(''), 'Урок MACD'), caption: 'Цвет столбика гистограммы для Long: зелёный: выше нуля и растёт (импульс ускоряется). Жёлтый: выше нуля, но уменьшается (импульс выдыхается). Красный: ниже нуля (импульс против). Лучше входить, когда столбики зелёные, а не на пике роста.' };
}

function lessonRsi() {
  const cs = data('trend'), c = cs.map((x) => x.c), R = rsi(c, 14), i1 = cs.length, i0 = i1 - 90, f = frame(cs, i0, i1, { h: 110, sub: 90 });
  const out = [grid(f), candles(f, cs), subPane(f)], Y2 = subY(f, 0, 100), band = (a, b, col, op) => rect(f.padL, Y2(b), f.xr - f.padL, Y2(a) - Y2(b), col, op);
  out.push(band(0, 40, DN, 0.12), band(40, 45, YEL, 0.16), band(45, 65, UP, 0.16), band(65, 70, YEL, 0.16), band(70, 100, DN, 0.12));
  [[40, 'красная зона ниже 40'], [45, '45'], [65, '65'], [70, 'порог 70 (акции), 75 (крипта)']].forEach(([v, s]) => out.push(ln(f.padL, Y2(v), f.xr, Y2(v), 'currentColor', 1, '3 3', 0.3), t(f.xr + 4, Y2(v) + 3, s.length > 4 ? '' : s, { op: 0.7 })));
  out.push(poly(f, R, BLUE, 1.6, Y2), t(f.padL + 4, f.subTop + 11, 'RSI 14'), t(f.padL + 4, Y2(55) + 3, 'зелёная зона 45–65 для Long', { c: UP, b: true }), t(f.padL + 4, Y2(85) + 3, 'перегрев: красная зона', { c: DN }), t(f.padL + 4, Y2(20) + 3, 'слабость: красная зона', { c: DN }));
  return { svg: wrap(f, out.join(''), 'Урок RSI'), caption: 'Для Long зелёный: RSI 45–65, здоровый импульс без перегрева. Жёлтый: 40–45 (слабоват) или 65–70 (разогрет). Красный: ниже 40 или выше порога перегрева. Для Short значение зеркалится (100 минус RSI). В сильном тренде RSI долго держится выше 60: это не повод сразу продавать.' };
}

function lessonAtr() {
  const cs = data('trend'), A = atr(cs.map((x) => x.h), cs.map((x) => x.l), cs.map((x) => x.c), 14), i1 = cs.length, i0 = i1 - 70, a = A[i1 - 1], e = cs[i1 - 1].c, stop = e - 2 * a, tp = e + 3 * a;
  const f = frame(cs, i0, i1, { h: 150, sub: 56, future: 16, extra: [stop, tp] });
  const out = [grid(f), candles(f, cs), subPane(f)], x0 = f.X(i1 - 1), xr = f.xr;
  out.push(rect(x0, f.Y(tp), xr - x0, f.Y(e) - f.Y(tp), UP, 0.16), rect(x0, f.Y(e), xr - x0, f.Y(stop) - f.Y(e), DN, 0.16), ln(f.padL, f.Y(tp), xr, f.Y(tp), UP, 1.3, '6 4'), ln(f.padL, f.Y(e), xr, f.Y(e), GREY, 1.3, '6 4'), ln(f.padL, f.Y(stop), xr, f.Y(stop), DN, 1.3, '6 4'));
  out.push(t(xr + 4, f.Y(tp) + 3, 'Тейк', { c: UP, b: true }), t(xr + 4, f.Y(e) + 3, 'Вход', { c: GREY, b: true }), t(xr + 4, f.Y(stop) + 3, 'Стоп', { c: DN, b: true }));
  out.push(t(x0 + 6, (f.Y(tp) + f.Y(e)) / 2 + 3, '+3 ATR', { c: UP, b: true }), t(x0 + 6, (f.Y(e) + f.Y(stop)) / 2 + 3, '−2 ATR', { c: DN, b: true }));
  const pct = A.map((v, i) => (fin(v) ? (v / cs[i].c) * 100 : NaN)), vs = pct.slice(i0, i1).filter(fin), lo = Math.min(...vs) * 0.9, hi = Math.max(...vs) * 1.1, Y2 = subY(f, lo, hi);
  out.push(poly(f, pct, PURPLE, 1.6, Y2), t(f.padL + 4, f.subTop + 11, `ATR 14 в процентах от цены: сейчас ${pct[i1 - 1].toFixed(2)} %`));
  return { svg: wrap(f, out.join(''), 'Урок ATR'), caption: 'ATR это обычный размах цены за свечу. Стоп и тейк откладываются от входа в ATR (по умолчанию 2 и 3), поэтому у спокойного актива они ближе, у подвижного дальше. Размер позиции считается так, чтобы убыток у стопа равнялся выбранному риску. ATR не говорит о направлении.' };
}

function lessonVolume() {
  const cs = data('vol'), i1 = cs.length, i0 = i1 - 60, f = frame(cs, i0, i1, { h: 110, sub: 80 }), out = [grid(f), candles(f, cs), subPane(f)];
  const v = cs.map((x) => x.v), avg = v.map((_, i) => (i < 20 ? NaN : v.slice(i - 20, i).reduce((s, x) => s + x, 0) / 20)), ratio = v.map((x, i) => (fin(avg[i]) ? x / avg[i] : NaN));
  const mxv = Math.max(...v.slice(i0, i1)) * 1.1, Y2 = subY(f, 0, mxv);
  let best = i0; for (let i = i0; i < i1; i++) if (fin(ratio[i]) && ratio[i] > (ratio[best] || 0)) best = i;
  for (let i = i0; i < i1; i++) { const r = ratio[i], col = !fin(r) ? GREY : r >= 1 ? UP : r >= 0.5 ? GREY : DN; out.push(rect(f.X(i) - f.bw / 2, Y2(v[i]), f.bw, Y2(0) - Y2(v[i]), col, 0.75)); }
  out.push(poly(f, avg, ORANGE, 1.4, Y2), t(f.padL + 4, f.subTop + 11, 'Объём свечи и средний объём 20 свечей (оранжевая)'));
  out.push(t(Math.min(f.X(best), f.xr - 60), Y2(v[best]) - 3, `×${ratio[best].toFixed(1).replace('.', ',')} к среднему`, { c: UP, b: true, a: 'middle' }));
  out.push(t(f.X(i1 - 4), Y2(v[i1 - 1]) - 14, '< 0,5: слабое движение', { c: DN, b: true, a: 'middle' }));
  return { svg: wrap(f, out.join(''), 'Урок объёма'), caption: 'Зелёные столбики: объём выше среднего (интерес есть). Серые: от 0,5 до 1 (норма). Красные: ниже 0,5 от среднего: такой сигнал приложение не показывает. Пробой на большом объёме надёжнее, чем на пустом рынке. У валют объёма нет, проверка не применяется.' };
}

function structData() {
  const cs = data('struct'), A = atr(cs.map((x) => x.h), cs.map((x) => x.l), cs.map((x) => x.c), 14), st = structure(cs, 5);
  return { cs, A, st, obs: orderBlocks(cs, st.events, A, 1.5), fvgs: fairValueGaps(cs, A, 0.3), sw: swings(cs, 5) };
}

function lessonSwing() {
  const { cs, sw } = structData(), f = frame(cs, 0, cs.length, { h: 190 }), out = [grid(f), candles(f, cs)];
  sw.forEach((s) => { const x = f.X(s.i); if (s.type === 'H') out.push(`<polygon points="${r1(x - 4)},${r1(f.Y(s.price) - 12)} ${r1(x + 4)},${r1(f.Y(s.price) - 12)} ${r1(x)},${r1(f.Y(s.price) - 5)}" fill="${GREY}"/>`); else out.push(`<polygon points="${r1(x - 4)},${r1(f.Y(s.price) + 12)} ${r1(x + 4)},${r1(f.Y(s.price) + 12)} ${r1(x)},${r1(f.Y(s.price) + 5)}" fill="${GREY}"/>`); });
  const lastH = [...sw].reverse().find((s) => s.type === 'H' && s.conf < cs.length);
  if (lastH) out.push(rect(f.X(lastH.i), f.padT, f.X(lastH.conf) - f.X(lastH.i), f.H1, YEL, 0.12), ln(f.X(lastH.i), f.Y(lastH.price) - 20, f.X(lastH.conf), f.Y(lastH.price) - 20, YEL, 1.3), t(f.X(lastH.i), f.Y(lastH.price) - 24, 'подтверждён через 5 свечей, не перерисовывается', { c: YEL, b: true }));
  return { svg: wrap(f, out.join(''), 'Урок свингов'), caption: 'Серые треугольники: свинг-максимум (остриём вниз над вершиной) и свинг-минимум (остриём вверх под впадиной). Свинг считается подтверждённым только через 5 свечей после себя (жёлтая полоса), поэтому не исчезает. Свинги это каркас структуры: от них считаются пробои и стоп.' };
}

function lessonBos() {
  const { cs, st } = structData(), f = frame(cs, 0, cs.length, { h: 190 }), out = [grid(f), candles(f, cs)];
  st.events.slice(-6).forEach((e) => {
    const y = f.Y(e.level), c = e.type === 'CHOCH' ? PURPLE : e.dir === 1 ? UP : DN, xa = f.X(e.swingIdx), xb = f.X(e.i);
    out.push(ln(xa, y, xb, y, c, 1.5, '5 3'), t((xa + xb) / 2, e.dir === 1 ? y - 4 : y + 12, e.type === 'CHOCH' ? 'CHoCH' : 'BOS', { c, b: true, a: 'middle', size: 11 }), `<circle cx="${r1(xb)}" cy="${r1(y)}" r="3" fill="${c}"/>`);
  });
  return { svg: wrap(f, out.join(''), 'Урок BOS и CHoCH'), caption: 'Линия идёт от свинга до свечи, которая закрылась за ним. BOS (зелёный вверх, красный вниз) продолжение тренда. CHoCH (фиолетовый) первое закрытие против прежнего тренда: ранний признак смены направления, ему нужно подтверждение индикаторами. Пробой тенью без закрытия не считается.' };
}

function lessonOb() {
  const { cs, st, obs } = structData(), f = frame(cs, 0, cs.length, { h: 190 }), out = [grid(f)];
  const z = [...obs].reverse().find((o) => o.dir === 1 && o.state !== 'broken') || obs[obs.length - 1], ev = z && st.events.find((e) => e.i === z.from);
  if (z) {
    out.push(rect(f.X(z.i) - f.step / 2, f.Y(z.hi), f.xr - f.X(z.i) + f.step / 2, f.Y(z.lo) - f.Y(z.hi), CY, 0.2, CY, z.state === 'tested' ? '4 3' : ''));
  }
  out.push(candles(f, cs));
  if (z && ev) { const y = f.Y(ev.level); out.push(ln(f.X(ev.swingIdx), y, f.X(ev.i), y, UP, 1.3, '5 3'), t(f.X(ev.i), y - 4, ev.type === 'CHOCH' ? 'CHoCH' : 'BOS', { c: UP, b: true, a: 'middle' })); }
  if (z) out.push(t(f.X(z.i) + 4, f.Y(z.hi) - 4, z.dir === 1 ? 'OB ▲ (бычий)' : 'OB ▼ (медвежий)', { c: CY, b: true, size: 11 }), t(f.xr - 4, f.Y(z.lo) + 12, z.state === 'tested' ? 'цену уже проверяли в зоне' : 'цена ещё не заходила', { c: CY, a: 'end' }));
  return { svg: wrap(f, out.join(''), 'Урок order block'), caption: 'Order block это последняя свеча перед сильным пробоем структуры: бирюзовая зона тянется вправо, пока её не отменят. Сплошная рамка: цена ещё не возвращалась. Пунктирная: цену уже проверяли в зоне. Закрытие за дальней границей отменяет зону. Это гипотеза о месте для входа на откате, а не гарантия отскока.' };
}

function lessonFvg() {
  const { cs, fvgs } = structData(), f = frame(cs, 0, cs.length, { h: 190 }), out = [grid(f)];
  const z = [...fvgs].reverse().find((g) => g.dir === 1 && g.state !== 'filled') || fvgs[fvgs.length - 1];
  if (z) out.push(rect(f.X(z.i - 2) - f.step / 2, f.Y(z.hi), f.xr - f.X(z.i - 2) + f.step / 2, f.Y(z.lo) - f.Y(z.hi), YEL, 0.22, YEL, z.state === 'partial' ? '4 3' : ''));
  out.push(candles(f, cs));
  if (z) out.push(rect(f.X(z.i - 2) - f.step / 2, f.padT, 3 * f.step, f.H1, GREY, 0.12), t(f.X(z.i - 2) - f.step / 2, f.padT + 10, '3 свечи подряд', { b: true }), t(f.X(z.i) + 8, f.Y(z.hi) - 4, z.dir === 1 ? 'FVG ▲' : 'FVG ▼', { c: YEL, b: true, size: 11 }), t(f.X(z.i) + 8, f.Y(z.lo) + 12, 'тени 1-й и 3-й свечи не пересекаются', { c: YEL }));
  return { svg: wrap(f, out.join(''), 'Урок fair value gap'), caption: 'Fair value gap: у трёх свечей подряд тень первой и тень третьей не пересекаются, а средняя прошла так быстро, что между ними осталась «пустота» (янтарная зона). Рынок часто возвращается её закрыть. Разрывы меньше 0,3 ATR считаются шумом, закрытые не показываются. В сильном тренде разрыв может не закрыться.' };
}

export const LESSON_FN = { ema: lessonEma, macd: lessonMacd, rsi: lessonRsi, atr: lessonAtr, volume: lessonVolume, swing: lessonSwing, bos: lessonBos, ob: lessonOb, fvg: lessonFvg };
const cache = {};
export function lesson(key) {
  if (!LESSON_FN[key]) return null;
  if (!cache[key]) { try { cache[key] = LESSON_FN[key](); } catch { cache[key] = null; } }
  return cache[key];
}
// Какие уроки показывать в каком блоке «Настроек анализа» (ключи совпадают с data-ind панели).
export const LESSONS_BY_BLOCK = { ema: ['ema'], macd: ['macd'], rsi: ['rsi'], atr: ['atr'], volume: ['volume'], structure: ['swing', 'bos', 'ob', 'fvg'] };
export const LESSON_TITLE = { ema: 'Как EMA выглядит на графике', macd: 'Как MACD выглядит на графике', rsi: 'Как RSI выглядит на графике', atr: 'Как ATR задаёт стоп и тейк', volume: 'Как объём подтверждает движение', swing: 'Свинги на графике', bos: 'BOS и CHoCH на графике', ob: 'Order block на графике', fvg: 'Fair value gap на графике' };
export const _internals = { data, structData, LEGS };
