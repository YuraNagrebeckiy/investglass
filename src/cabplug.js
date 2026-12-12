// Реестр модулей кабинета. Модуль (акции, облигации, крипта) регистрируется один раз и получает место в карточке брокера, учёт своей стоимости в капитале и подписи операций, не меняя cabinet.js.
// Поля модуля: id; brokerHtml(b, ctx) -> строка HTML; bind(sec, ctx); valueOf(state) -> рубли в капитале; onOpen(ctx); opLabels { тип: подпись }.
// ctx: { getState(), apply(результат, сообщение), rerender(), fees, fmt: { rub, sg, num4, esc } }.
export const plugins = [];
export function register(p) {
  if (p && p.id && !plugins.some((x) => x.id === p.id)) plugins.push(p);
}
