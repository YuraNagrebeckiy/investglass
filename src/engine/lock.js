// Фиксация параметров сделки в журнале: печать считается от рынка, тикера, направления, цены входа, стопа, цели, объёма, капитала и времени записи.
// Для стопа и цели берутся начальные значения (stop0 и tp0, если уровни двигали вручную), поэтому движение стопа и тейка печать не ломает: оно пишется отдельной историей.
// Это защита от случайных правок и признак изменения (не криптозащита: данные хранятся на устройстве). Если параметр изменить, печать перестаёт совпадать.
export const lockString = (r) => [r.market, r.symbol, r.dir, r.price, r.stop0 != null ? r.stop0 : r.stop, r.tp0 != null ? r.tp0 : r.tp, r.qty, r.equity, r.ts].join('|');

export function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

export const sealOf = (r) => fnv(lockString(r));

// 'none' — запись не фиксировалась, 'ok' — параметры не менялись, 'broken' — параметры изменены после записи.
export function checkSeal(r) {
  if (!r || !r.locked || !r.seal) return 'none';
  return sealOf(r) === r.seal ? 'ok' : 'broken';
}
