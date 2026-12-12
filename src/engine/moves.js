// Ручное движение стопа и тейка у открытой сделки: проверка нового уровня, запись в историю и текущий риск по текущему стопу.
// Чистые функции без обращения к странице. Начальные стоп и тейк хранятся в stop0 и tp0 (по ним считаются печать записи и итог в R),
// в полях stop и tp лежат текущие уровни, а каждое движение попадает в rec.moves с временем, ценой рынка и причиной.
export const KINDS = { stop: 'Стоп', tp: 'Тейк' };

export const REASONS = [
  { id: 'trail', kinds: ['stop'], text: 'Подтянул стоп за новым свингом или уровнем (в сторону прибыли)' },
  { id: 'be', kinds: ['stop'], text: 'Перевёл стоп в безубыток' },
  { id: 'lock', kinds: ['stop'], text: 'Зафиксировал часть прибыли стопом' },
  { id: 'widen', kinds: ['stop'], text: 'Отодвинул стоп, чтобы цену не выбило (нарушение плана)' },
  { id: 'closer', kinds: ['tp'], text: 'Приблизил цель: рядом сильный уровень или сопротивление' },
  { id: 'farther', kinds: ['tp'], text: 'Отодвинул цель: рынок идёт сильнее ожиданий' },
  { id: 'typo', kinds: ['stop', 'tp'], text: 'Исправил ошибку ввода' },
  { id: 'own', kinds: ['stop', 'tp'], text: 'Другая причина (опишу сам)' },
];

export const reasonText = (id, own) => {
  const r = REASONS.find((x) => x.id === id);
  if (!r) return String(own || '').trim();
  return id === 'own' ? String(own || '').trim() : r.text + (own && String(own).trim() ? ': ' + String(own).trim() : '');
};

const dsign = (r) => (r.dir === 'short' ? -1 : 1);
export const initialLevels = (r) => ({ stop: +(r.stop0 != null ? r.stop0 : r.stop), tp: +(r.tp0 != null ? r.tp0 : r.tp) });

// Ставка комиссии записи: из самой записи, затем из плана (комиссия при стопе делится на объём × (вход + начальный стоп)), иначе 0,1 %.
export function feeRateOf(r) {
  if (+r.feeRate > 0) return +r.feeRate;
  const p = r.plan, s0 = initialLevels(r).stop;
  if (p && +r.qty > 0 && +p.feesAtStop > 0 && s0 > 0) { const f = p.feesAtStop / (r.qty * (r.price + s0)); if (Number.isFinite(f) && f > 0 && f < 0.05) return f; }
  return 0.001;
}

// Сколько вы потеряете, если сработает стоп (по умолчанию текущий), с комиссиями и запланированным переносом. locked: сколько прибыли гарантирует стоп, если он уже в плюсе.
export function riskNow(rec, stop = rec.stop) {
  const q = +rec.qty, e = +rec.price, s = +stop, d = dsign(rec);
  if (!(q > 0 && e > 0 && s > 0)) return { loss: 0, locked: 0, net: 0 };
  const carry = rec.plan && +rec.plan.carry > 0 ? +rec.plan.carry : 0;
  const net = d * (e - s) * q + feeRateOf(rec) * q * (e + s) + carry;
  return { loss: Math.max(0, net), locked: Math.max(0, -net), net };
}

// Проверка нового уровня. ctx.last: текущая цена рынка (если известна), ctx.other: новое значение второго уровня, если вы двигаете оба сразу.
export function checkMove(rec, kind, to, ctx = {}) {
  const p = +to, d = dsign(rec), cur = +rec[kind], warns = [], res = { error: null, warns, violation: false, dirn: 0 };
  const other = ctx.other > 0 ? +ctx.other : kind === 'stop' ? +rec.tp : +rec.stop, last = +ctx.last;
  if (!(p > 0)) { res.error = 'Введите цену больше нуля.'; return res; }
  if (Math.abs(p - cur) <= Math.abs(cur) * 1e-9) { res.error = 'Новая цена совпадает с текущей.'; return res; }
  if (kind === 'stop' && d * (p - other) >= 0) { res.error = 'Стоп должен стоять по другую сторону от цели: ' + (d > 0 ? 'ниже' : 'выше') + ' неё.'; return res; }
  if (kind === 'tp' && d * (p - other) <= 0) { res.error = 'Цель должна стоять дальше стопа в сторону прибыли: ' + (d > 0 ? 'выше' : 'ниже') + ' него.'; return res; }
  if (last > 0 && kind === 'stop' && d * (p - last) >= 0) { res.error = `Стоп стоит не с той стороны от текущей цены (${last}): заявка сработает сразу. Чтобы выйти сейчас, закройте позицию.`; return res; }
  res.dirn = d * (p - cur);
  if (kind === 'stop' && res.dirn < 0) { res.violation = true; warns.push('Стоп отодвигается от цены против позиции: убыток при срабатывании станет больше плана. Это нарушение плана, оно попадёт в историю.'); }
  if (kind === 'tp' && res.dirn > 0) warns.push('Цель отодвигается: проверьте, что у цены есть место до неё (нет сильного уровня на пути), иначе прибыль может развернуться в убыток.');
  if (kind === 'tp' && d * (p - rec.price) <= 0) warns.push('Цель не лучше цены входа: выход по ней даст убыток после комиссий.');
  if (last > 0 && kind === 'tp' && d * (p - last) <= 0) warns.push(`Цель не дальше текущей цены (${last}): заявка исполнится сразу.`);
  return res;
}

// Согласуются ли выбранная причина и фактическое движение.
export function reasonCheck(kind, id, dirn) {
  if (kind === 'stop' && ['trail', 'be', 'lock'].includes(id) && dirn < 0) return 'Причина «в сторону прибыли», а стоп отодвигается против позиции.';
  if (kind === 'stop' && id === 'widen' && dirn > 0) return 'Причина «отодвинул стоп», а стоп подтягивается к прибыли.';
  if (kind === 'tp' && id === 'closer' && dirn > 0) return 'Причина «приблизил цель», а цель отодвигается.';
  if (kind === 'tp' && id === 'farther' && dirn < 0) return 'Причина «отодвинул цель», а цель приближается.';
  return '';
}

// Применяет движение к записи (изменяет её) и дописывает историю. Возвращает { ok, entry } или { ok: false, error }.
export function applyMove(rec, kind, to, opt = {}) {
  const chk = checkMove(rec, kind, to, opt);
  if (chk.error) return { ok: false, error: chk.error };
  const reason = reasonText(opt.reasonId, opt.reasonOwn);
  if (!reason || (opt.reasonId === 'own' && reason.length < 3)) return { ok: false, error: 'Укажите причину движения.' };
  if (rec.stop0 == null) rec.stop0 = +rec.stop;
  if (rec.tp0 == null) rec.tp0 = +rec.tp;
  const from = +rec[kind];
  rec[kind] = +to;
  const entry = { ts: new Date(opt.now || Date.now()).toISOString(), kind, from, to: +to, market: +opt.last > 0 ? +opt.last : null, reasonId: opt.reasonId || 'own', reason, violation: chk.violation };
  rec.moves = (rec.moves || []).concat(entry);
  if (rec.plan) { if (rec.plan.lossNet0 == null) rec.plan.lossNet0 = rec.plan.lossNet; rec.plan.lossNet = riskNow(rec).loss; }
  return { ok: true, entry, check: chk };
}

export const violationCount = (rec) => (rec.moves || []).filter((m) => m.violation).length;
export const movesOf = (rec, kind) => (rec.moves || []).filter((m) => !kind || m.kind === kind);
export function movesSummary(rec, kind) {
  return movesOf(rec, kind).map((m) => `${String(m.ts).slice(5, 16).replace('T', ' ')} ${m.kind === 'stop' ? 'стоп' : 'тейк'} ${m.from} → ${m.to}${m.violation ? ' (нарушение плана)' : ''}: ${m.reason}`).join('; ');
}
