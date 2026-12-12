// Собственные индикаторы структуры рынка (аналоги известных инструментов Smart Money, без чужого кода): свинги, BOS и CHoCH, order block, fair value gap.
// Все построения используют только закрытые свечи и подтверждённые свинги: свинг подтверждается через len свечей, поэтому сигнал не перерисовывается.
// Правила (общие, открытые определения):
// 1. Свинг-максимум: максимум свечи выше максимумов len свечей слева и не ниже len свечей справа (минимум зеркально).
// 2. BOS: закрытие за последним неразрушенным свингом по направлению текущего тренда. CHoCH: первое закрытие за свингом против тренда.
// 3. Order block: у бычьего пробоя свеча с самым низким минимумом на отрезке от пробитого свинга до пробоя (у медвежьего с самым высоким максимумом),
//    если ход до пробоя не меньше impulseK × ATR. Состояния: fresh (цена не заходила), tested (заходила), broken (закрытие за дальней границей).
// 4. FVG: у трёх подряд свечей тени первой и третьей не пересекаются; разрыв не меньше fvgK × ATR. Состояния: open, partial, filled.
import { atr as atrFn } from './indicators.js';

export const DEFAULTS = { len: 5, impulseK: 1.5, fvgK: 0.3, blockK: 1 };

export function swings(cs, len) {
  const n = cs.length, out = [];
  for (let i = len; i < n - len; i++) {
    let hi = true, lo = true;
    for (let k = 1; k <= len; k++) {
      if (!(cs[i].h > cs[i - k].h) || !(cs[i].h >= cs[i + k].h)) hi = false;
      if (!(cs[i].l < cs[i - k].l) || !(cs[i].l <= cs[i + k].l)) lo = false;
    }
    if (hi) out.push({ i, type: 'H', price: cs[i].h, conf: i + len });
    if (lo) out.push({ i, type: 'L', price: cs[i].l, conf: i + len });
  }
  return out;
}

export function structure(cs, len = DEFAULTS.len) {
  const n = cs.length, sw = swings(cs, len), events = [];
  let trend = 0, hiS = null, loS = null, p = 0;
  for (let k = 0; k < n; k++) {
    while (p < sw.length && sw[p].conf <= k) { const s = { ...sw[p++], broken: false }; if (s.type === 'H') hiS = s; else loS = s; }
    const c = cs[k].c;
    if (hiS && !hiS.broken && c > hiS.price) { events.push({ i: k, dir: 1, type: trend === -1 ? 'CHOCH' : 'BOS', level: hiS.price, swingIdx: hiS.i }); hiS.broken = true; trend = 1; }
    else if (loS && !loS.broken && c < loS.price) { events.push({ i: k, dir: -1, type: trend === 1 ? 'CHOCH' : 'BOS', level: loS.price, swingIdx: loS.i }); loS.broken = true; trend = -1; }
  }
  return { trend, events, lastHigh: hiS, lastLow: loS, swings: sw };
}

export function orderBlocks(cs, events, atrArr, impulseK = DEFAULTS.impulseK) {
  const n = cs.length, out = [];
  for (const e of events) {
    const a = atrArr[e.i];
    if (!(a > 0)) continue;
    let j = e.swingIdx;
    for (let m = e.swingIdx; m <= e.i; m++) if (e.dir === 1 ? cs[m].l < cs[j].l : cs[m].h > cs[j].h) j = m;
    const move = e.dir === 1 ? cs[e.i].c - cs[j].l : cs[j].h - cs[e.i].c;
    if (!(move >= impulseK * a)) continue;
    const z = { dir: e.dir, i: j, lo: cs[j].l, hi: cs[j].h, from: e.i, type: e.type, state: 'fresh' };
    for (let m = e.i + 1; m < n; m++) {
      if (e.dir === 1 ? cs[m].c < z.lo : cs[m].c > z.hi) { z.state = 'broken'; break; }
      if (e.dir === 1 ? cs[m].l <= z.hi : cs[m].h >= z.lo) z.state = 'tested';
    }
    out.push(z);
  }
  return out;
}

export function fairValueGaps(cs, atrArr, fvgK = DEFAULTS.fvgK) {
  const n = cs.length, out = [];
  for (let i = 2; i < n; i++) {
    const a = atrArr[i];
    if (!(a > 0)) continue;
    let z = null;
    if (cs[i].l > cs[i - 2].h && cs[i].l - cs[i - 2].h >= fvgK * a) z = { dir: 1, i, lo: cs[i - 2].h, hi: cs[i].l, state: 'open' };
    else if (cs[i].h < cs[i - 2].l && cs[i - 2].l - cs[i].h >= fvgK * a) z = { dir: -1, i, lo: cs[i].h, hi: cs[i - 2].l, state: 'open' };
    if (!z) continue;
    for (let m = i + 1; m < n; m++) {
      if (z.dir === 1 ? cs[m].l <= z.lo : cs[m].h >= z.hi) { z.state = 'filled'; break; }
      if (z.dir === 1 ? cs[m].l < z.hi : cs[m].h > z.lo) z.state = 'partial';
    }
    out.push(z);
  }
  return out;
}

// Проверка структуры для сделки в сторону dir ('long' или 'short'). ok: true/false, либо null, если свечей мало (тогда правило не применяется).
export function structureCheck(cs, dir, opt = {}) {
  const o = { ...DEFAULTS, ...opt }, n = cs ? cs.length : 0;
  if (n < 2 * o.len + 25) return { ok: null, note: 'Свечей мало для построения структуры.', reasons: [] };
  const d = dir === 'short' ? -1 : 1;
  const A = atrFn(cs.map((x) => x.h), cs.map((x) => x.l), cs.map((x) => x.c), 14), atr = A[n - 1], price = cs[n - 1].c;
  if (!(atr > 0)) return { ok: null, note: 'ATR не посчитан.', reasons: [] };
  const st = structure(cs, o.len), last = st.events[st.events.length - 1] || null;
  const obs = orderBlocks(cs, st.events, A, o.impulseK).filter((z) => z.state !== 'broken'), fvgs = fairValueGaps(cs, A, o.fvgK).filter((z) => z.state !== 'filled');
  const support = d === 1 ? st.lastLow : st.lastHigh, reasons = [];
  if (!last || last.dir !== d) reasons.push(!last ? 'Подтверждённых пробоев структуры пока нет.' : 'Последний пробой структуры направлен против сделки.');
  if (support && (d === 1 ? price <= support.price : price >= support.price)) reasons.push('Цена уже за последним подтверждённым свингом, который служит опорой для стопа.');
  const wall = obs.find((z) => z.dir === -d && (d === 1 ? (price >= z.lo && price <= z.hi) || (z.lo >= price && z.lo - price <= o.blockK * atr) : (price >= z.lo && price <= z.hi) || (z.hi <= price && price - z.hi <= o.blockK * atr)));
  if (wall) reasons.push('Прямо на пути к цели свежая противоположная зона order block (ближе ' + o.blockK + ' ATR).');
  const near = (z) => price >= z.lo - 0.5 * atr && price <= z.hi + 0.5 * atr;
  const ownOb = obs.find((z) => z.dir === d && near(z)), ownFvg = fvgs.find((z) => z.dir === d && near(z));
  return {
    ok: reasons.length === 0, reasons, trend: st.trend, len: o.len, atr,
    last: last ? { type: last.type, dir: last.dir, age: n - 1 - last.i, level: last.level } : null,
    support: support ? support.price : null,
    wall: wall ? { lo: wall.lo, hi: wall.hi, state: wall.state } : null,
    ownOb: ownOb ? { lo: ownOb.lo, hi: ownOb.hi, state: ownOb.state } : null, ownFvg: ownFvg ? { lo: ownFvg.lo, hi: ownFvg.hi, state: ownFvg.state } : null,
    quality: ownOb || ownFvg ? 'pullback' : 'trend',
  };
}
