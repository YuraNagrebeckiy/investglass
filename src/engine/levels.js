// Ручные уровни стопа и тейка перед входом. Расчёт позиции принимает коэффициенты ATR, поэтому ваши цены переводятся в коэффициенты, и вся остальная математика (объём, комиссии, риск, лимиты) остаётся прежней.
// Рекомендация приложения хранится отдельно от того, что вы выбрали: так в журнале видно, чем ваш вход отличался от идеи.

const num = (x) => (Number.isFinite(+x) && x !== '' && x !== null ? +x : NaN);

// Проверка уровней: стоп с убыточной стороны от входа, тейк с прибыльной, ATR известен.
export function checkLevels({ dir, entry, stop, tp, atr }) {
  const e = num(entry), s = num(stop), t = num(tp), a = num(atr), long = dir !== 'short';
  if (!(e > 0) || !(a > 0)) return { ok: false, error: 'Нет цены входа или ATR.' };
  if (!(s > 0) || !(t > 0)) return { ok: false, error: 'Укажите цену стопа и тейка.' };
  if (long ? s >= e : s <= e) return { ok: false, error: long ? 'Стоп при покупке должен быть ниже входа.' : 'Стоп при шорте должен быть выше входа.' };
  if (long ? t <= e : t >= e) return { ok: false, error: long ? 'Тейк при покупке должен быть выше входа.' : 'Тейк при шорте должен быть ниже входа.' };
  return { ok: true, error: null };
}

// Коэффициенты ATR, дающие ровно эти цены: подставляются в cfg вместо stopK и tpK.
export function kFromLevels(o) {
  const c = checkLevels(o);
  if (!c.ok) return { ...c, stopK: null, tpK: null };
  const e = +o.entry, a = +o.atr;
  return { ok: true, error: null, stopK: Math.abs(e - +o.stop) / a, tpK: Math.abs(+o.tp - e) / a };
}

// Что записать в журнал: рекомендация приложения, ваши уровни на входе и чем они отличаются (в долях ATR и в процентах цены).
export function levelsRecord({ dir, entry, atr, reco, actual }) {
  const e = +entry, a = +atr, r = { stop: +reco.stop, tp: +reco.tp }, f = { stop: +actual.stop, tp: +actual.tp };
  const same = (x, y) => Math.abs(x - y) <= Math.abs(y) * 1e-9;
  const changed = !(same(r.stop, f.stop) && same(r.tp, f.tp));
  const d = (x, y) => ({ atr: a > 0 ? (x - y) / a : null, pct: e > 0 ? ((x - y) / e) * 100 : null });
  return { v: 1, dir: dir === 'short' ? 'short' : 'long', entry: e, atr: a, reco: r, actual: f, edited: changed, stopDiff: d(f.stop, r.stop), tpDiff: d(f.tp, r.tp) };
}
