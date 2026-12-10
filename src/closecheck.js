// Проверка цены выхода при закрытии сделки. Чистые функции без обращения к странице, поэтому их легко проверять.
export const SAME_TOL = 0.0005;

export function exitChoices(rec, last) {
  const list = [];
  if (+rec.tp > 0) list.push({ id: 'tp', label: 'По тейку', price: +rec.tp });
  if (+rec.stop > 0) list.push({ id: 'stop', label: 'По стопу', price: +rec.stop });
  if (+last > 0) list.push({ id: 'mkt', label: 'По текущей цене', price: +last });
  list.push({ id: 'own', label: 'Своя цена', price: null });
  return list;
}

export function checkExit(rec, price, note = '') {
  const p = +price, e = +rec.price, d = rec.dir === 'short' ? -1 : 1, warns = [];
  if (!(p > 0)) return { error: 'Введите цену выхода больше нуля.', warns };
  if (Math.abs(p / e - 1) < SAME_TOL) warns.push(`Цена выхода совпадает с ценой входа (${e}): результат будет равен минус комиссии. Если вы вышли по тейку или стопу, выберите их в списке.`);
  const n = String(note).toLowerCase();
  if (/тейк|take|прибыл|плюс/.test(n) && d * (p - e) <= 0) warns.push('В заметке указан плюс или тейк, а цена выхода не лучше цены входа.');
  if (/стоп|stop|убыт|минус/.test(n) && d * (p - e) > 0) warns.push('В заметке указан стоп или минус, а цена выхода лучше цены входа.');
  return { error: null, warns };
}
