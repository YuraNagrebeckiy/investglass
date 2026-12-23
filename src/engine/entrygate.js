// Правила «идеального входа» для автоторговли: чистые функции без сети и хранилища.
// Вход возможен только если свежий пересчёт ядра (analyzer.js) по-прежнему даёт LONG или SHORT, данные пригодны, цена не ушла от сигнала,
// структура рынка не против сделки, а встречный уровень поддержки или сопротивления не ближе 1,5 ATR.
// Дополнительно (score100.js): отказ при ADX ниже 20 или ADX 25 и выше против сделки, при красных EMA или MACD на уточнении входа, при новостях против; остальное даёт баллы и минусы по шкале 0–100, вход с оценки minScore (по умолчанию 75).
// Любой отказ возвращает причину для журнала решений.
// Причины, когда плана сделки нет: no_data (расчёт не вернулся, свечи не загрузились), bad_quality (данных недостаточно), no_signal (сигнал пропал), no_plan (сигнал есть, а стоп и тейк не рассчитаны).
// Структура и уровни берутся из an.ext (analyzer.js считает их по закрытым свечам основного таймфрейма только после того, как вердикт LONG или SHORT определён). Если an.ext нет или свечей мало, структура, уровни и шкала 0–100 не блокируют, а красный индикатор на уточнении входа действует по прежнему правилу.
import { TF_SEC } from './horizons.js';
import { scoreSignal } from './score100.js';

const fin = Number.isFinite;
export const GATE_DEFAULTS = { allowLong: true, allowShort: true, strongOnly: false, minStrength: 0, maxChaseAtr: 0.5, maxAgeMs: 20 * 60e3, requireEntryTf: false, structureGate: true, minLevelAtr: 1.5, scoreGate: true, minScore: 75, adxFlat: 20, adxTrend: 25, news: null };
const no = (reason, text) => ({ ok: false, reason, text });
const anyRed = (L) => !!L && [L.ema, L.macd, L.rsi].includes('red');

// Расстояние в ATR до ближайшего встречного уровня на пути сделки: сопротивление выше цены для Long, поддержка ниже цены для Short. Уровни позади цены не считаются. null: уровней на пути нет или данных нет.
export function levelAhead(levels, dir, price, atr) {
  if (!levels || !(atr > 0) || !(price > 0)) return null;
  const list = (dir === 'long' ? levels.resistances : levels.supports) || [];
  const d = list.map((l) => (dir === 'long' ? l.p - price : price - l.p) / atr).filter((x) => fin(x) && x >= 0);
  return d.length ? Math.min(...d) : null;
}

export function entryGate(an, price, cfg = {}) {
  const c = { ...GATE_DEFAULTS, ...cfg }, now = fin(c.now) ? c.now : Date.now();
  if (!an) return no('no_data', 'Нет данных для расчёта: свечи не загрузились или анализ не вернул результат');
  const m = /^(STRONG_)?(LONG|SHORT)$/.exec(an.verdict || '');
  if (!an.plan || !an.spec) {
    if (!m) return an.quality && !['ok', 'limited'].includes(an.quality.status) ? no('bad_quality', 'Данных недостаточно для расчёта') : no('no_signal', `Вердикт ${an.verdict || '—'}: условий входа нет`);
    return no('no_plan', 'Сигнал есть, но план сделки (стоп и тейк) не рассчитан');
  }
  if (!m) return no('no_signal', `Вердикт ${an.verdict || '—'}: условий входа нет`);
  const dir = m[2].toLowerCase(), strong = !!m[1];
  if (!an.quality || !['ok', 'limited'].includes(an.quality.status)) return no('bad_quality', 'Данных недостаточно для входа');
  if (dir === 'long' && !c.allowLong) return no('long_disabled', 'Long выключен в настройках автоторговли');
  if (dir === 'short' && !c.allowShort) return no('short_disabled', 'Short выключен в настройках автоторговли');
  if (c.strongOnly && !strong) return no('not_strong', 'Включён режим «только сильные сигналы», а сигнал обычный');
  if (!(an.strength >= c.minStrength)) return no('weak', `Сила сигнала ${an.strength} ниже порога ${c.minStrength}`);
  if (!fin(an.calcAt) || now - an.calcAt > c.maxAgeMs) return no('stale', 'Расчёт устарел, нужен свежий пересчёт');
  if (!(fin(price) && price > 0)) return no('no_price', 'Нет текущей цены');
  const A = an.plan.atr;
  if (!(A > 0)) return no('no_atr', 'ATR недоступен');
  const chase = Math.abs(price - an.plan.entry) / A;
  if (chase > c.maxChaseAtr) return no('chased', `Цена ушла от сигнала на ${chase.toFixed(2)} ATR, допустимо ${c.maxChaseAtr}`);
  const E = an.tfs && an.tfs[an.spec.roles.entry], x = an.ext || null, useScore = c.scoreGate !== false && !!x;
  if (!E && c.requireEntryTf) return no('no_entry_tf', `Нет данных таймфрейма уточнения входа ${an.spec.roles.entry}`);
  if (E && !useScore && anyRed(E.lights[dir])) return no('entry_red', `На ${an.spec.roles.entry} есть красный индикатор против сделки`);
  if (c.structureGate && x && x.struct && x.struct.ok === false) return no('structure', `Структура рынка не подтверждает вход: ${(x.struct.reasons || []).join(' ') || 'нет данных о пробое'}`);
  const near = x && c.minLevelAtr > 0 ? levelAhead(x.levels, dir, price, A) : null;
  if (near !== null && near < c.minLevelAtr) return no('level', `Ближайший ${dir === 'long' ? 'уровень сопротивления' : 'уровень поддержки'} всего в ${near.toFixed(1)} ATR от цены, нужно не меньше ${c.minLevelAtr}`);
  if (useScore) {
    const s = scoreSignal(an, price, { news: c.news, levelAtr: near, minLevelAtr: c.minLevelAtr, adxFlat: c.adxFlat, adxTrend: c.adxTrend });
    if (s.refuse) return no(s.refuse.reason, s.refuse.text);
    if (s.score < c.minScore) return no('low_score', `Оценка ${s.score} из 100 ниже порога ${c.minScore}. Не хватает: ${s.lacks}`);
    return { ok: true, dir, strong, verdict: an.verdict, strength: an.strength, chaseAtr: chase, levelAtr: near, score: s.score, scoreLabel: s.label, scoreParts: s.parts, scorePenalties: s.penalties };
  }
  return { ok: true, dir, strong, verdict: an.verdict, strength: an.strength, chaseAtr: chase, levelAtr: near };
}

const rnd = (v) => (fin(v) ? +Number(v).toPrecision(5) : null);
// Снимок условий входа: цвета индикаторов по таймфреймам, значения RSI, MACD, объёма, ADX, результат структуры и расстояние до встречного уровня. Сохраняется в позиции (analysis.ctx) и попадает в журнал и выгрузку, чтобы пороги можно было проверять по реальным сделкам.
export function snapshotOf(an, price, gate = null) {
  try {
    const r = an.spec.roles, dir = an.dir, T = an.tfs || {}, L = (tf) => (T[tf] && T[tf].lights && T[tf].lights[dir]) || null, P = T[r.primary], v = (P && P.values) || {}, x = an.ext || {}, s = x.struct;
    return {
      lights: { primary: L(r.primary), confirm: L(r.confirm), entry: L(r.entry) },
      rsi: rnd(v.rsi), macdHist: rnd(v.macdHist), volRatio: rnd(v.volRatio), atrPct: v.price > 0 ? rnd((v.atr / v.price) * 100) : null, scores: an.scores ? { long: rnd(an.scores.long), short: rnd(an.scores.short) } : null,
      adx: x.adx ? { adx: rnd(x.adx.adx), pdi: rnd(x.adx.pdi), mdi: rnd(x.adx.mdi) } : null,
      struct: s ? { ok: s.ok, last: s.last || null, support: rnd(s.support), quality: s.quality || null, reasons: s.reasons || [] } : null,
      levelAtr: rnd(levelAhead(x.levels, dir, price > 0 ? price : v.price, an.plan && an.plan.atr)),
      score: gate && fin(gate.score) ? gate.score : null, scoreParts: gate && gate.scoreParts ? gate.scoreParts : null, scorePenalties: gate && gate.scorePenalties ? gate.scorePenalties : null,
    };
  } catch { return null; }
}

// Решение для симулятора. Вход по текущей цене: свеча входа синтетическая (открытие равно текущей цене), её время это начало текущей свечи отслеживания,
// signalT на секунду раньше, чтобы свеча не считалась прошедшей. Ключ сигнала привязан к основной свече: по одному сигналу одна сделка.
// Отслеживание позиции идёт по таймфрейму уточнения входа, а если он дневной или длиннее, по основному.
export function buildDecision(an, { name, price, nowSec, fee = 0.001, gate = null }) {
  const roles = an.spec.roles, track = (TF_SEC[roles.entry] || 1e9) <= 86400 ? roles.entry : roles.primary, sec = TF_SEC[track] || 900;
  const open = Math.floor(nowSec / sec) * sec, P = an.tfs[roles.primary];
  const decision = {
    key: `${an.market}:${an.id}:${an.hz}:${an.dir}:${P.values.t}`, market: an.market, id: an.id, name: name || an.id, hz: an.hz, dir: an.dir, signalT: open - 1,
    plan: { atr: an.plan.atr, stopK: an.plan.stopK, tpK: an.plan.tpK, tf: track },
    analysis: { core: an.core, signature: an.signature, verdict: an.verdict, strength: an.strength, ctx: snapshotOf(an, price, gate) }, feeRate: fee,
  };
  return { decision, candles: [{ t: open, o: price, h: price, l: price, c: price }], trackTf: track };
}
