// Аналитическое ядро: один актив, один горизонт, все расчёты в одном месте. Long и Short оцениваются независимо, горизонты не подменяют друг друга.
// Индикаторы берутся из indicators.js и signal.js (volumeRatio), собственных реализаций EMA, RSI, MACD и ATR здесь нет.
// Недостаток истории не превращается в нейтральный сигнал: при нехватке данных у основного или подтверждающего таймфрейма вердикт NO_TRADE с причиной. Если истории мало даже после глубокой загрузки, причина говорит прямо: горизонт для этого актива не считается (актив торгуется недавно или данные не добрались).
// Версия 1: тренд (EMA), импульс (MACD), перегрев (RSI), ATR, относительный объём, качество данных. Структура, уровни и фундамент подключаются отдельными шагами.
// Для направленного вердикта (LONG или SHORT) дополнительно считаются структура рынка, уровни и ADX по закрытым свечам основного таймфрейма (res.ext). Вердикт они не меняют: их использует проверка входа (entrygate.js) и снимок условий входа.
// План с нереальным ATR (десятки процентов за свечу), целью ниже нуля или стопом не с той стороны не допускается (plansane.js): это признак испорченных свечей.
import { ema, rsi, macd, atr, last } from './indicators.js';
import { volumeRatio } from './signal.js';
import { horizonSpec, THRESH, HORIZON_KEYS, TF_SEC, CORE_VERSION } from './horizons.js';
import { resample4h } from './resample.js';
import { structureCheck } from './structure.js';
import { levelsFrom } from './sr.js';
import { adxLast } from './adx.js';
import { planProblem } from './plansane.js';

const fin = Number.isFinite;
const LV = { green: 1, yellow: 0, red: -1 };
// Длина свинга для структуры по горизонтам: те же значения, что в scan.js (HZ.struct) и assess.js.
const STRUCT_LEN = { short: 3, mid: 5, long: 10 };

// Структура, уровни и ADX по закрытым свечам основного таймфрейма. Любая ошибка расчёта даёт null для этой части и не ломает ядро.
export function extrasOf(cs, dir, hz) {
  if (!cs || !cs.length || !dir) return null;
  const out = { struct: null, levels: null, adx: null };
  try { out.struct = structureCheck(cs, dir, { len: STRUCT_LEN[hz] }); } catch { /* структура не посчитана */ }
  try { out.levels = levelsFrom(cs); } catch { /* уровни не посчитаны */ }
  try { out.adx = adxLast(cs); } catch { /* ADX не посчитан */ }
  return out;
}

// Закрытые свечи. Признак closed источника главнее. Для производных свечей используется end. Если признака нет, свеча считается формирующейся до конца своего периода.
export function closedOnly(cs, tf, nowMs) {
  if (!Array.isArray(cs) || !cs.length) return { candles: [], dropped: 0, known: true };
  const l = cs[cs.length - 1], now = nowMs / 1000;
  let forming, known = true;
  if (l.closed === false) forming = true;
  else if (l.closed === true) forming = false;
  else if (l.end != null) forming = now < l.end;
  else { known = false; forming = now < l.t + (TF_SEC[tf] || 0); }
  return forming ? { candles: cs.slice(0, -1), dropped: 1, known } : { candles: cs, dropped: 0, known };
}

export function tfValues(cs, spec) {
  const c = cs.map((x) => x.c), h = cs.map((x) => x.h), l = cs.map((x) => x.l), n = c.length, emas = {};
  for (const p of spec.ema) emas[p] = last(ema(c, p));
  const M = macd(c), A = atr(h, l, c, 14), R = rsi(c, 14);
  return { n, price: last(c), emas, macdHist: last(M.hist), macdPrev: M.hist[n - 2], rsi: last(R), atr: last(A), volRatio: volumeRatio(cs), t: cs[n - 1] && cs[n - 1].t };
}

export function tfLights(v, dir, spec) {
  const d = dir === 'short' ? -1 : 1, out = { ema: null, macd: null, rsi: null };
  const need = spec.ema.filter((p) => p !== 200 || spec.ema200Required);
  if (need.every((p) => fin(v.emas[p]))) {
    const use = spec.ema.filter((p) => fin(v.emas[p])), e = (p) => v.emas[p] * d;
    let stack = v.price * d > e(use[0]);
    for (let i = 0; i < use.length - 1; i++) stack = stack && (i === use.length - 2 ? e(use[i]) >= e(use[i + 1]) : e(use[i]) > e(use[i + 1]));
    // Зелёный: цена выше быстрой EMA, линии выстроены по порядку, последняя пара нестрого (как в signal.js). Жёлтый: цена выше второй EMA. Иначе красный.
    out.ema = stack ? 'green' : v.price * d > e(use[1]) ? 'yellow' : 'red';
  }
  if (fin(v.macdHist) && fin(v.macdPrev)) out.macd = v.macdHist * d < 0 ? 'red' : v.macdHist * d > 0 && (v.macdHist - v.macdPrev) * d > 0 ? 'green' : 'yellow';
  if (fin(v.rsi)) { const x = d === 1 ? v.rsi : 100 - v.rsi; out.rsi = x >= 45 && x <= 65 ? 'green' : (x > 65 && x <= spec.rsiOver) || (x >= 40 && x < 45) ? 'yellow' : 'red'; }
  return out;
}
const score = (L) => { const a = [L.ema, L.macd, L.rsi]; return a.some((x) => x == null) ? null : a.reduce((s, x) => s + LV[x], 0) / 3; };
const allGreen = (L) => L && L.ema === 'green' && L.macd === 'green' && L.rsi === 'green';
const anyRed = (L) => L && [L.ema, L.macd, L.rsi].includes('red');

// input: { market, id, byTf: { tf: свечи }, meta?: { tf: { closeOnly } }, hz, now, fee }
export function analyzeHorizon(input) {
  const { market, id, byTf = {}, meta = {}, hz, now = Date.now(), fee = 0.001 } = input;
  const spec = horizonSpec(market, hz), base = { core: CORE_VERSION, market, id, hz, calcAt: now };
  if (spec.unsupported) return { ...base, verdict: 'NO_TRADE', dir: null, strength: 0, quality: { status: 'unsupported', reasons: [spec.reason], tfs: {} }, tfs: {}, scores: {}, plan: null, reasons: [spec.reason], signature: 'unsupported' };
  const roleOf = { [spec.roles.primary]: 'primary', [spec.roles.confirm]: 'confirm', [spec.roles.entry]: 'entry' };
  const q = { status: 'ok', reasons: [], tfs: {} }, tfs = {}, limited = [], broken = [];
  let primaryCs = null;
  for (const tf of spec.tfs) {
    const role = roleOf[tf], info = { role, bars: 0, dropped: 0, closedKnown: true, derived: null };
    q.tfs[tf] = info;
    const young = role === 'entry' ? '' : `: истории мало, горизонт «${spec.label}» для него не считается (актив торгуется недавно или данные не добрались)`;
    let raw = byTf[tf];
    if ((!raw || !raw.length) && spec.derived[tf] && byTf[spec.derived[tf]] && byTf[spec.derived[tf]].length) { raw = resample4h(byTf[spec.derived[tf]]); info.derived = spec.derived[tf]; }
    if (!raw || !raw.length) { (role === 'entry' ? limited : broken).push(`нет свечей ${tf} (${role === 'primary' ? 'основной' : role === 'confirm' ? 'подтверждение' : 'уточнение входа'})`); continue; }
    const cl = closedOnly(raw, tf, now);
    info.dropped = cl.dropped; info.closedKnown = cl.known; info.bars = cl.candles.length;
    if (role === 'primary') primaryCs = cl.candles;
    if (!cl.known) limited.push(`${tf}: признака закрытия свечи нет, определено по времени`);
    if (info.derived) limited.push(`${tf}: построен из ${info.derived}`);
    if (meta[tf] && meta[tf].closeOnly) { (role === 'entry' ? limited : broken).push(`${tf}: источник даёт только цену закрытия, ATR и объём недостоверны`); continue; }
    if (cl.candles.length < THRESH.minBars) { (role === 'entry' ? limited : broken).push(`${tf}: ${cl.candles.length} свечей, нужно не меньше ${THRESH.minBars}${young}`); continue; }
    const v = tfValues(cl.candles, spec);
    const need = spec.ema.filter((p) => p !== 200 || spec.ema200Required).find((p) => !fin(v.emas[p]));
    if (need !== undefined) (role === 'entry' ? limited : broken).push(`${tf}: недостаточно истории для EMA ${need} (${cl.candles.length} свечей)${young}`);
    else if (!spec.ema200Required && !fin(v.emas[200])) limited.push(`${tf}: EMA 200 не рассчитана (мало истории), оценка без неё`);
    if (!fin(v.volRatio) && role === 'primary') limited.push(`${tf}: объёма нет в данных`);
    tfs[tf] = { role, values: v, lights: { long: tfLights(v, 'long', spec), short: tfLights(v, 'short', spec) } };
  }
  const P = tfs[spec.roles.primary], C = tfs[spec.roles.confirm], E = tfs[spec.roles.entry];
  const unknownP = P && ['long', 'short'].some((d) => score(P.lights[d]) == null), unknownC = C && ['long', 'short'].some((d) => score(C.lights[d]) == null);
  if (unknownP || unknownC) broken.push('у основного или подтверждающего таймфрейма не все индикаторы посчитаны');
  q.status = broken.length || !P || !C ? 'insufficient' : limited.length ? 'limited' : 'ok';
  q.reasons = [...broken, ...limited];
  const res = { ...base, spec: { roles: spec.roles, ema: spec.ema, stopK: spec.stopK, tpK: spec.tpK, minRR: spec.minRR }, quality: q, tfs, scores: {}, plan: null, verdict: 'NO_TRADE', dir: null, strength: 0, reasons: [] };
  res.signature = spec.tfs.map((tf) => `${tf}:${q.tfs[tf].bars}:${tfs[tf] ? tfs[tf].values.t : '-'}`).join('|');
  if (q.status === 'insufficient') { res.reasons = ['Данных недостаточно для оценки: ' + broken.join('; ')]; return res; }
  const w = { primary: THRESH.wPrimary, confirm: THRESH.wConfirm };
  for (const d of ['long', 'short']) res.scores[d] = (score(P.lights[d]) * w.primary + score(C.lights[d]) * w.confirm) / (w.primary + w.confirm);
  const best = res.scores.long >= res.scores.short ? 'long' : 'short';
  res.strength = Math.round(((res.scores[best] + 1) / 2) * 100);
  const pv = P.values, price = pv.price, A = pv.atr;
  const dirOk = (d) => allGreen(P.lights[d]) && !anyRed(C.lights[d]) && res.scores[d] >= THRESH.enter;
  const dir = ['long', 'short'].find(dirOk) || null;
  const planFor = (d) => {
    const s = d === 'short' ? -1 : 1, stop = price - s * spec.stopK * A, tp = price + s * spec.tpK * A, f = 2 * fee * price;
    return { dir: d, entry: price, stop, tp, atr: A, stopK: spec.stopK, tpK: spec.tpK, rrNet: (spec.tpK * A - f) / (spec.stopK * A + f), minRR: spec.minRR, tf: spec.roles.primary };
  };
  if (!fin(A) || !(A > 0) || !(price > 0)) { res.reasons = ['ATR недоступен']; return res; }
  if (!dir) {
    res.verdict = 'WAIT'; res.dir = best; res.plan = planFor(best);
    const d = best === 'long' ? 'Long' : 'Short', L = P.lights[best];
    res.reasons = [`${d}: нужны три зелёных индикатора на ${spec.roles.primary} и отсутствие красных на ${spec.roles.confirm}`, `на ${spec.roles.primary}: EMA ${L.ema}, MACD ${L.macd}, RSI ${L.rsi}`];
    return res;
  }
  res.dir = dir; res.plan = planFor(dir);
  const bad = planProblem({ dir, price, stop: res.plan.stop, tp: res.plan.tp, atr: A, tf: spec.roles.primary });
  if (bad) { res.verdict = 'NO_TRADE'; res.reasons = [bad]; return res; }
  if (fin(pv.volRatio) && pv.volRatio < THRESH.volMin) { res.verdict = 'NO_TRADE'; res.reasons = [`объём ${pv.volRatio.toFixed(2)} от среднего, ниже ${THRESH.volMin}`]; return res; }
  if (!(res.plan.rrNet >= spec.minRR)) { res.verdict = 'NO_TRADE'; res.reasons = [`прибыль к риску после комиссий ${res.plan.rrNet.toFixed(2)} ниже ${spec.minRR}`]; return res; }
  const strong = res.scores[dir] >= THRESH.strong && allGreen(C.lights[dir]) && !(E && anyRed(E.lights[dir]));
  res.verdict = (strong ? 'STRONG_' : '') + dir.toUpperCase();
  res.reasons = [`основной ${spec.roles.primary}: все три индикатора зелёные`, `подтверждение ${spec.roles.confirm}: красных нет${allGreen(C.lights[dir]) ? ', все зелёные' : ''}`, E ? `уточнение входа ${spec.roles.entry}: ${anyRed(E.lights[dir]) ? 'есть красный индикатор' : 'против сделки нет'}` : 'уточнение входа недоступно'];
  res.ext = extrasOf(primaryCs, dir, hz);
  return res;
}

// Три горизонта считаются независимо, один за другим. Сводка расхождений только описывает их, в общий балл они не смешиваются.
export function analyzeAll(input) {
  const out = {};
  for (const hz of HORIZON_KEYS) out[hz] = analyzeHorizon({ ...input, hz });
  const side = (r) => (/LONG/.test(r.verdict) ? 'Long' : /SHORT/.test(r.verdict) ? 'Short' : null), names = { short: 'краткосрок', mid: 'среднесрок', long: 'долгосрок' };
  const sides = HORIZON_KEYS.map((h) => [h, side(out[h])]).filter(([, s]) => s);
  out.conflicts = new Set(sides.map(([, s]) => s)).size > 1 ? [`Горизонты расхождаются: ${sides.map(([h, s]) => names[h] + ' ' + s).join(', ')}.`] : [];
  return out;
}
