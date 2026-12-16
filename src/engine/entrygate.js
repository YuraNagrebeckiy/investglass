// Правила «идеального входа» для автоторговли: чистые функции без сети и хранилища.
// Вход возможен только если свежий пересчёт ядра (analyzer.js) по-прежнему даёт LONG или SHORT, данные пригодны, цена не ушла от сигнала,
// а на таймфрейме уточнения входа нет красных индикаторов против сделки. Любой отказ возвращает причину для журнала решений.
// Причины, когда плана сделки нет: no_data (расчёт не вернулся, свечи не загрузились), bad_quality (данных недостаточно), no_signal (сигнал пропал), no_plan (сигнал есть, а стоп и тейк не рассчитаны).
import { TF_SEC } from './horizons.js';

const fin = Number.isFinite;
export const GATE_DEFAULTS = { allowLong: true, allowShort: true, strongOnly: false, minStrength: 0, maxChaseAtr: 0.5, maxAgeMs: 20 * 60e3, requireEntryTf: false };
const no = (reason, text) => ({ ok: false, reason, text });
const anyRed = (L) => !!L && [L.ema, L.macd, L.rsi].includes('red');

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
  const E = an.tfs && an.tfs[an.spec.roles.entry];
  if (E) { if (anyRed(E.lights[dir])) return no('entry_red', `На ${an.spec.roles.entry} есть красный индикатор против сделки`); }
  else if (c.requireEntryTf) return no('no_entry_tf', `Нет данных таймфрейма уточнения входа ${an.spec.roles.entry}`);
  return { ok: true, dir, strong, verdict: an.verdict, strength: an.strength, chaseAtr: chase };
}

// Решение для симулятора. Вход по текущей цене: свеча входа синтетическая (открытие равно текущей цене), её время это начало текущей свечи отслеживания,
// signalT на секунду раньше, чтобы свеча не считалась прошедшей. Ключ сигнала привязан к основной свече: по одному сигналу одна сделка.
// Отслеживание позиции идёт по таймфрейму уточнения входа, а если он дневной или длиннее, по основному.
export function buildDecision(an, { name, price, nowSec, fee = 0.001 }) {
  const roles = an.spec.roles, track = (TF_SEC[roles.entry] || 1e9) <= 86400 ? roles.entry : roles.primary, sec = TF_SEC[track] || 900;
  const open = Math.floor(nowSec / sec) * sec, P = an.tfs[roles.primary];
  const decision = {
    key: `${an.market}:${an.id}:${an.hz}:${an.dir}:${P.values.t}`, market: an.market, id: an.id, name: name || an.id, hz: an.hz, dir: an.dir, signalT: open - 1,
    plan: { atr: an.plan.atr, stopK: an.plan.stopK, tpK: an.plan.tpK, tf: track },
    analysis: { core: an.core, signature: an.signature, verdict: an.verdict, strength: an.strength }, feeRate: fee,
  };
  return { decision, candles: [{ t: open, o: price, h: price, l: price, c: price }], trackTf: track };
}
