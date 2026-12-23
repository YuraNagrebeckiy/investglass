// Единая точка входа для уровней WATCH / POTENTIAL / TOP: считает ядро (analyzer.js), добавляет ADX, структуру и уровни на основном таймфрейме, применяет те же правила входа (entryGate) и шкалу 0–100 (tierscale.js).
// Telegram, панель отбора и автоторговля должны вызывать именно эту функцию, тогда расхождений между ними быть не может.
// input: как у analyzeHorizon ({ market, id, byTf, meta, hz, now, fee }). o: { price, quoteAt, news, gateCfg } (gateCfg это настройки автоторговли, чтобы решение входа совпадало; news попадает и в оценку 0–100: новости против дают отказ).
import { analyzeHorizon, closedOnly } from './analyzer.js';
import { horizonSpec, THRESH } from './horizons.js';
import { resample4h } from './resample.js';
import { structureCheck } from './structure.js';
import { levelsFrom } from './sr.js';
import { entryGate } from './entrygate.js';
import { adxLast } from './adx.js';
import { classify } from './tiers.js';
import { scoreFor, applyScale } from './tierscale.js';

// Длина свинга для структуры по горизонтам: те же значения, что в scan.js (HZ.struct).
const STRUCT = { short: { len: 3 }, mid: { len: 5 }, long: { len: 10 } };

export function assess(input, o = {}) {
  const now = Number.isFinite(input.now) ? input.now : Date.now(), an = analyzeHorizon({ ...input, now });
  const s = an.scores || {}, dir = an.dir || (Number.isFinite(s.long) && Number.isFinite(s.short) ? (s.long >= s.short ? 'long' : 'short') : null);
  if (!an.spec || !dir) return classify(an, { now });
  const p = an.spec.roles.primary, spec = horizonSpec(input.market, input.hz), byTf = input.byTf || {};
  let raw = byTf[p];
  if ((!raw || !raw.length) && spec.derived && spec.derived[p] && byTf[spec.derived[p]]) raw = resample4h(byTf[spec.derived[p]]);
  const cs = raw && raw.length ? closedOnly(raw, p, now).candles : [];
  const extras = cs.length ? { adx: adxLast(cs), struct: structureCheck(cs, dir, STRUCT[input.hz]), levels: levelsFrom(cs) } : {};
  // Если ядро не принесло свои ADX, структуру и уровни, правила входа берут эти, иначе проверка структуры и уровней молча пропускалась бы.
  if (!an.ext && cs.length) an.ext = extras;
  const price = Number.isFinite(o.price) && o.price > 0 ? o.price : null;
  const gate = price ? entryGate(an, price, { ...(o.gateCfg || {}), now, news: o.news || null }) : null;
  const out = classify(an, { now, price, quoteAt: o.quoteAt, news: o.news, gate, thresh: THRESH, ...extras });
  try { if (price) applyScale(out, an, { gate, sc: scoreFor(an, price, { news: o.news }) }); } catch { /* шкала не посчиталась: остаётся прежний результат */ }
  return out;
}
