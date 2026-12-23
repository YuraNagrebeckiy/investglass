// Уровни WATCH, POTENTIAL и TOP SIGNAL по единой шкале 0–100 (score100.js) и тем же правилам входа, что у автоторговли (entrygate.js). Чистые функции без сети.
// classify() из tiers.js даёт таблицу индикаторов, новости и котировку; applyScale() поверх неё переопределяет уровень по новым правилам:
// TOP: направленный вердикт ядра, отказов нет, оценка не ниже 75, правила входа автоторговли пройдены, котировка свежая, новости не против.
// POTENTIAL: направление подтверждено, отказов нет, оценка 60–74 (не хватает баллов до входа), котировка свежая.
// WATCH: направление есть, но входу пока мешает «устранимая» причина (ADX ниже 20, структура, встречный уровень, объём, цена ушла, красный индикатор на уточнении, прибыль к риску) или оценка ниже 60.
// Отказы, говорящие что направление не подтверждено (ADX против, красный подтверждающий ТФ, новости против), уровня не дают.
import { scoreSignal } from './score100.js';
import { levelAhead } from './entrygate.js';
import { TIER_LABEL, TIER_STATUS } from './tiers.js';

export const SCALE = { top: 75, potential: 60 };
export const WATCHABLE = new Set(['adx_flat', 'structure', 'level', 'chased', 'entry_red', 'volume', 'rr', 'low_score']);
const dirOk = (v, dir) => new RegExp(`^(STRONG_)?${String(dir).toUpperCase()}$`).test(v || '');

// Оценка 0–100 для результата ядра. Без данных об ADX, структуре и уровнях (an.ext) шкала не считается: null.
export function scoreFor(an, price, o = {}) {
  if (!an || !an.plan || !an.spec || !an.dir || !an.ext) return null;
  try {
    const near = an.ext.levels ? levelAhead(an.ext.levels, an.dir, price, an.plan.atr) : null;
    return scoreSignal(an, price, { news: o.news || null, levelAtr: near });
  } catch { return null; }
}

// out: результат classify(); gate: результат entryGate; sc: результат scoreFor. Без оценки (sc === null) результат остаётся как есть.
export function applyScale(out, an, { gate = null, sc = null } = {}) {
  if (!out || !an || !sc) return out;
  const dir = out.dir, directional = !!dir && dirOk(an.verdict, dir), newsBad = !!(out.news && out.news.verdict === 'against'), fresh = !!(out.quote && out.quote.fresh);
  const ok = !!sc.ok, score = ok ? sc.score : null;
  Object.assign(out, { score100: score, scoreLabel: ok ? sc.label : null, scoreParts: ok ? sc.parts : null, scorePenalties: ok ? sc.penalties : [], scoreLacks: ok ? sc.lacks : '' });
  const refuse = sc.refuse ? sc.refuse : gate && !gate.ok ? { reason: gate.reason, text: gate.text } : null;
  out.refuse = refuse;
  let tier = 'REJECTED';
  if (directional && !newsBad) {
    if (gate && gate.ok) tier = fresh ? 'TOP' : 'WATCH';
    else if (ok && score >= SCALE.potential && score < SCALE.top && fresh && (!gate || gate.reason === 'low_score')) tier = 'POTENTIAL';
    else if ((sc.refuse && WATCHABLE.has(sc.refuse.reason)) || (ok && (score < SCALE.potential || (gate && !gate.ok && WATCHABLE.has(gate.reason))))) tier = 'WATCH';
  }
  out.tier = tier; out.label = TIER_LABEL[tier]; out.status = TIER_STATUS[tier];
  const c = (id, text, v) => ({ id, text, ok: !!v });
  out.conditions = [
    c('core', 'Ядро даёт вердикт LONG или SHORT', directional),
    c('norefuse', 'Нет отказов: ADX, подтверждающий и уточняющий таймфреймы, структура, уровни, объём, прибыль к риску', ok),
    c('score', `Оценка не ниже ${SCALE.top}`, score != null && score >= SCALE.top),
    c('news', 'Новости не против направления', !newsBad),
    c('quote', 'Котировка свежая', fresh),
    c('gate', gate && !gate.ok ? `Правила входа автоторговли: ${gate.text}` : 'Правила входа автоторговли пройдены', gate && gate.ok),
  ];
  const miss = [];
  if (tier !== 'TOP') {
    if (sc.refuse) miss.push(sc.refuse.text);
    else if (ok && score < SCALE.top) miss.push(`Оценка ${score} из 100, для входа нужно ${SCALE.top}${sc.lacks ? `. Не хватает: ${sc.lacks}` : ''}`);
    if (gate && !gate.ok && (!sc.refuse || gate.reason !== sc.refuse.reason) && gate.reason !== 'low_score') miss.push(gate.text);
    if (!fresh) miss.push('Котировка не подтверждена как свежая');
  }
  out.missing = miss;
  if (sc.refuse && !out.negatives.includes('Отказ: ' + sc.refuse.text)) out.negatives.unshift('Отказ: ' + sc.refuse.text);
  out.why = ok ? `Оценка ${score} из 100 (${sc.label}).${sc.lacks ? ' Не хватает: ' + sc.lacks + '.' : ''}` : sc.refuse ? `Отказ: ${sc.refuse.text}.` : out.why;
  out.reasons = tier === 'REJECTED' ? [refuse ? refuse.text : 'Условий для наблюдения нет.'] : [out.why];
  out.fingerprint = [tier, dir, score != null ? Math.round(score / 5) * 5 : 'x', refuse ? refuse.reason : '-', out.news ? out.news.verdict : 'none', gate && gate.ok ? 'g1' : 'g0'].join('|');
  return out;
}
