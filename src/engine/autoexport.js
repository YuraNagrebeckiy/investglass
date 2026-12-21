// Выгрузка данных автоторговли в файлы: сделки, журнал решений (в том числе отказы с причинами), операции кабинета. Чистые функции без страницы и сети.
// CSV рассчитан на русский Excel: разделитель «;», десятичная запятая, кодировка UTF-8 с меткой BOM. Время показывается в часовом поясе устройства (tz можно задать).
import { REASON_RU } from './autoview.js';
import { reasonText } from './tgtiers.js';

const SEP = ';';
const fin = Number.isFinite;
export const num = (x, d = 8) => (x !== null && x !== '' && x !== undefined && fin(+x) ? String(+(+x).toFixed(d)).replace('.', ',') : '');
const cell = (v) => { const s = v == null ? '' : String(v); return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCsv = (cols, rows) => '\ufeff' + [cols.map((c) => cell(c.title)).join(SEP), ...rows.map((r) => cols.map((c) => cell(c.get(r))).join(SEP))].join('\r\n') + '\r\n';
export const when = (ms, tz) => (ms > 0 ? new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) }).replace(',', '') : '');
export const inPeriod = (ms, from) => from == null || (ms > 0 && ms >= from);
const CUR = { crypto: 'USDT', moex: 'RUB' };

export function tradeCols(tz) {
  return [
    { title: 'ID сделки', get: (r) => r.p.id }, { title: 'Рынок', get: (r) => (r.cls === 'crypto' ? 'Крипта' : 'Мосбиржа') }, { title: 'Тикер', get: (r) => r.p.symbol }, { title: 'Название', get: (r) => r.p.name || r.p.symbol },
    { title: 'Направление', get: (r) => (r.p.dir === 'short' ? 'Short' : 'Long') }, { title: 'Горизонт', get: (r) => r.p.hz || '' }, { title: 'Статус', get: (r) => (r.p.status === 'closed' ? 'закрыта' : r.p.status === 'review' ? 'проверить' : 'открыта') },
    { title: 'Открыта', get: (r) => when((r.p.openedAt || r.p.fillT || 0) * 1000, tz) }, { title: 'Цена входа', get: (r) => num(r.p.entry) }, { title: 'Объём', get: (r) => num(r.p.qty) }, { title: 'Сумма входа', get: (r) => num(r.p.qty * r.p.entry, 2) },
    { title: 'Стоп', get: (r) => num(r.p.stop) }, { title: 'Тейк', get: (r) => num(r.p.tp) }, { title: 'Комиссия входа', get: (r) => num(r.p.feeIn, 4) },
    { title: 'Закрыта', get: (r) => (r.p.status === 'closed' ? when((r.p.exitT || 0) * 1000, tz) : '') }, { title: 'Цена выхода', get: (r) => num(r.p.exit) }, { title: 'Причина выхода', get: (r) => REASON_RU[r.p.exitReason] || r.p.exitReason || '' },
    { title: 'Комиссия выхода', get: (r) => num(r.p.feeOut, 4) }, { title: 'Результат до комиссий', get: (r) => num(r.p.gross, 4) }, { title: 'Итог после комиссий', get: (r) => num(r.p.net, 4) }, { title: 'Итог в R', get: (r) => num(r.p.pnlR, 2) }, { title: 'Валюта', get: (r) => CUR[r.cls] },
    { title: 'Запуск счёта', get: (r) => (r.p.archived ? 'прошлый (архив)' : 'текущий') },
  ];
}
// positions: { crypto: [...], moex: [...] }. В период попадают сделки, открытые или закрытые в нём, и все ещё открытые.
export function tradeRows(positions, from) {
  const out = [];
  for (const cls of Object.keys(positions)) for (const p of positions[cls] || []) {
    const o = (p.openedAt || p.fillT || 0) * 1000, c = (p.exitT || 0) * 1000;
    if (p.status !== 'closed' || inPeriod(o, from) || inPeriod(c, from)) out.push({ cls, p, t: o });
  }
  return out.sort((a, b) => b.t - a.t);
}

export const kindRu = (k) => (k === 'open' ? 'ВХОД' : String(k).startsWith('close:') ? 'ВЫХОД: ' + (REASON_RU[String(k).slice(6)] || String(k).slice(6)) : String(k).startsWith('skip:') ? 'Отказ входа' : String(k));
export function decisionCols(tz) {
  return [
    { title: 'Время', get: (r) => when(r.d.at, tz) }, { title: 'Рынок', get: (r) => (r.cls === 'crypto' ? 'Крипта' : 'Мосбиржа') }, { title: 'Тип', get: (r) => kindRu(r.d.kind) }, { title: 'Актив', get: (r) => String(r.d.key || '').split(':')[1] || r.d.id || '' },
    { title: 'Горизонт', get: (r) => r.d.hz || String(r.d.key || '').split(':')[2] || '' }, { title: 'Причина или детали', get: (r) => (String(r.d.kind).startsWith('skip:') ? reasonText(String(r.d.kind).slice(5), r.d.text) : r.d.text || (r.d.verdict ? `${r.d.verdict}, сила ${r.d.strength}, цена ${r.d.price}` : fin(r.d.net) ? 'итог ' + num(r.d.net, 4) : '')) },
    { title: 'Ключ', get: (r) => r.d.key || '' },
  ];
}
export function decisionRows(decisions, from) {
  const out = [];
  for (const cls of Object.keys(decisions)) for (const d of decisions[cls] || []) if (inPeriod(d.at, from)) out.push({ cls, d });
  return out.sort((a, b) => b.d.at - a.d.at);
}

export const OP_RU = { start: 'Старт', topup: 'Пополнение', deposit: 'Завод', withdraw: 'Вывод', tax: 'Налог', trade: 'Сделка', fxbuy: 'Покупка валюты', fxsell: 'Продажа валюты', selftax: 'Налог по валюте', tradeopen: 'Покупка (журнал)', tradeclose: 'Закрытие сделки', bondbuy: 'Покупка облигаций', bondcoupon: 'Купон по облигации', bondamort: 'Погашение или амортизация' };
const balText = (o) => (o.bal ? [...new Set([...Object.keys(o.bal.before || {}), ...Object.keys(o.bal.after || {})])].map((k) => `${k.replace('STK:', '').replace(/^POS:.*/, 'в сделке')} ${num((o.bal.before || {})[k] || 0, 4)} → ${num((o.bal.after || {})[k] || 0, 4)}`).join('; ') : '');
export function opCols(tz) {
  return [
    { title: 'Дата', get: (o) => when(o.ts, tz) }, { title: 'Операция', get: (o) => OP_RU[o.type] || o.type }, { title: 'Брокер', get: (o) => o.broker || '' }, { title: 'Валюта', get: (o) => o.cur || '' }, { title: 'Сумма', get: (o) => num(o.amount, 4) },
    { title: 'Комиссия', get: (o) => num(o.fee, 4) }, { title: 'Результат (прибыль или убыток)', get: (o) => num(o.gain, 4) }, { title: 'Остатки до → после', get: balText }, { title: 'Комментарий', get: (o) => o.note || '' },
  ];
}
export const opRows = (ops, from) => (ops || []).filter((o) => inPeriod(o.ts, from)).sort((a, b) => b.ts - a.ts);

export const fileName = (kind, now = Date.now()) => `autotrade-${kind}-${new Date(now).toISOString().slice(0, 10)}.${kind === 'json' ? 'json' : 'csv'}`;
