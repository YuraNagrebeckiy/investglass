// Общий кэш результатов анализа: ключ рынок, актив, горизонт. Скринер, общий анализ, карточка и автоторговля читают отсюда один и тот же результат,
// поэтому показатели для одного актива, горизонта и момента расчёта совпадают. Подпись signature фиксирует, по каким свечам он посчитан.
const store = new Map();
export const keyOf = (market, id, hz) => `${market}:${id}:${hz}`;
export function put(res) { store.set(keyOf(res.market, res.id, res.hz), res); return res; }
export function get(market, id, hz, { maxAgeMs = Infinity, now = Date.now() } = {}) {
  const r = store.get(keyOf(market, id, hz));
  return r && now - r.calcAt <= maxAgeMs ? r : null;
}
export const sameInputs = (a, b) => !!a && !!b && a.signature === b.signature;
export const clear = () => store.clear();
export const size = () => store.size;
