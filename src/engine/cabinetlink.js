// Связь автоторговли с «Кабинетом»: деньги на сделки берутся со счёта брокера в кабинете (крипта: брокер по крипте в USD (USDT), Мосбиржа: выбранный брокер в рублях).
// Каждая позиция автоторговли резервирует на счёте брокера маржу и комиссию входа (как сделки из журнала), а при закрытии возвращает маржу с результатом.
// Если денег на счёте не хватает, вход не проводится, и причина с точными суммами записывается в журнал решений. Чистые функции: кабинет передаётся как store из ledgerstore.js.
import { openTrade, closeTrade, accountFor, cashCur } from './tradeops.js';

const marketOf = (cls) => (cls === 'crypto' ? 'crypto' : 'stock');
export const CAB_LABEL = { USD: 'USD (USDT)', RUB: '₽' };

// Счёт кабинета для класса: { key, brokerId, name, cur, cash } или null, если брокер не добавлен.
export function cabinetAccount(state, cls, brokerId) {
  const acc = accountFor(state, { market: marketOf(cls), broker: brokerId });
  if (!acc) return null;
  const cur = cashCur(marketOf(cls));
  return { key: acc.key, brokerId: acc.brokerId, name: acc.name, cur, cash: (acc.cash && acc.cash[cur]) || 0 };
}
// Брокеры для выбора: крипта имеет одного брокера по крипте, у Мосбиржи их может быть несколько.
export function brokersOf(state, cls) {
  const cur = cashCur(marketOf(cls));
  return state.brokers.filter((b) => (cls === 'crypto' ? b.kind === 'crypto' : b.kind !== 'crypto')).map((b) => ({ brokerId: b.brokerId, name: b.name, cash: (b.cash && b.cash[cur]) || 0, cur }));
}

// Резерв денег под позицию. Повторный вызов по той же позиции безопасен (кабинет отвечает duplicate).
export function reserveFunds(cab, cls, brokerId, pos, now = Date.now) {
  let acc = null;
  const r = cab.run((s) => {
    acc = accountFor(s, { market: marketOf(cls), broker: brokerId });
    if (!acc) return { error: cls === 'crypto' ? 'Брокер по крипте не добавлен в «Кабинете».' : 'Брокер Мосбиржи не добавлен в «Кабинете».' };
    return openTrade(s, acc.key, { id: pos.id, symbol: pos.symbol, market: pos.market === 'crypto' ? 'crypto' : 'stock', dir: pos.dir, margin: pos.qty * pos.entry, fee: pos.feeIn, qty: pos.qty, price: pos.entry, lev: 1, ts: (pos.openedAt || Math.floor(now() / 1000)) * 1000 });
  }, { opId: 'autoopen-' + pos.id, now: now() });
  if (r.error && !r.duplicate) return { ok: false, text: r.error, short: r.short, need: r.need, have: r.have };
  return { ok: true, key: acc && acc.key };
}

// Возврат денег по закрытой позиции: маржа плюс результат плюс комиссия входа (она уже учтена в результате). Нет позиции в кабинете: возвращать нечего.
export function releaseFunds(cab, pos, now = Date.now) {
  const credit = pos.qty * pos.entry + pos.net + pos.feeIn;
  const r = cab.run((s) => {
    const b = s.brokers.find((x) => x.positions && x.positions[pos.id]);
    if (!b) return { error: 'Позиции нет на счёте кабинета.', missing: true };
    return closeTrade(s, b.key, { id: pos.id, credit, net: pos.net, exitPrice: pos.exit, ts: (pos.exitT || Math.floor(now() / 1000)) * 1000 });
  }, { opId: 'autoclose-' + pos.id, now: now() });
  if (r.error && !r.duplicate && !r.missing) return { ok: false, text: r.error };
  return { ok: true };
}

// Закрытые позиции симулятора, по которым деньги ещё не вернулись в кабинет, возвращаются и помечаются fundsReturned.
export async function syncClosed(simStore, cab, now = Date.now) {
  const done = [], failed = [];
  for (const p of await simStore.listPositions('closed')) {
    if (p.fundsReturned) continue;
    const r = releaseFunds(cab, p, now);
    if (!r.ok) { failed.push({ id: p.id, text: r.text }); continue; }
    await simStore.backend.batch([{ op: 'put', store: 'positions', value: { ...p, fundsReturned: true } }]);
    done.push(p.id);
  }
  return { done, failed };
}

// Заморозка выделенной суммы: пока автоторговля включена, деньги лежат в кабинете отдельной позицией «Автоторговля (резерв)»,
// поэтому их нельзя случайно потратить в других разделах. При выключении резерв возвращается с итогом (прибыль или убыток).
export const freezeId = (cls) => 'autofreeze-' + cls;
export function frozenOf(state, cls) {
  for (const b of state.brokers) { const p = b.positions && b.positions[freezeId(cls)]; if (p) return { key: b.key, name: b.name, margin: p.margin, brokerId: b.brokerId }; }
  return null;
}
export function freezeFunds(cab, cls, brokerId, amount, now = Date.now) {
  const r = cab.run((s) => {
    const acc = accountFor(s, { market: marketOf(cls), broker: brokerId });
    if (!acc) return { error: cls === 'crypto' ? 'Брокер по крипте не добавлен в «Кабинете».' : 'Брокер Мосбиржи не добавлен в «Кабинете».' };
    return openTrade(s, acc.key, { id: freezeId(cls), symbol: 'Автоторговля (резерв)', market: cls === 'crypto' ? 'crypto' : 'stock', dir: 'long', margin: amount, fee: 0, qty: 1, price: amount, lev: 1, ts: now() });
  }, { opId: 'autofreeze-' + cls + '-' + now() + '-' + Math.random().toString(36).slice(2, 8), now: now() });
  if (r.error && !r.duplicate) return { ok: false, text: r.error };
  return { ok: true };
}
// Позиции автоторговли, проведённые в кабинете (engine/automirror.js) и ещё не закрытые там.
export function mirroredOpen(state, cls) {
  const out = [];
  for (const b of state.brokers) for (const [k, p] of Object.entries(b.positions || {})) if (k.startsWith('auto:') && p.auto && p.auto.cls === cls) out.push(k);
  return out;
}
// finalCash: сколько осталось на виртуальном счёте автоторговли после закрытия позиций; разница с замороженной суммой и есть итог (по Мосбирже он попадает в налоговую базу брокера).
// Пока в кабинете есть непроведённые закрытия сделок автоторговли, резерв не возвращается: иначе деньги этих сделок вернулись бы дважды. Модуль automirrorrun.js проводит закрытия и повторяет возврат сам.
export function thawFunds(cab, cls, finalCash, now = Date.now) {
  const r = cab.run((s) => {
    const f = frozenOf(s, cls);
    if (!f) return { error: 'Резерва нет.', missing: true };
    if (mirroredOpen(s, cls).length) return { error: 'Закрытые сделки автоторговли ещё проводятся в кабинете, возврат денег завершится сам через несколько секунд.', pending: true };
    return closeTrade(s, f.key, { id: freezeId(cls), credit: finalCash, net: finalCash - f.margin, exitPrice: finalCash, ts: now() });
  }, { opId: 'autothaw-' + cls + '-' + now() + '-' + Math.random().toString(36).slice(2, 8), now: now() });
  if (r.pending && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ig-mirror-thaw', { detail: { cls } }));
  if (r.error && !r.duplicate && !r.missing) return { ok: false, text: r.error, pending: !!r.pending };
  return { ok: true };
}

// Изменение замороженной суммы на ходу: delta > 0 замораживает ещё, delta < 0 возвращает часть. Операция атомарная: резерв закрывается без результата и открывается заново на новую сумму;
// если денег не хватает или новая сумма не больше нуля, кабинет остаётся без изменений.
export function resizeFreeze(cab, cls, delta, now = Date.now) {
  if (!Number.isFinite(delta)) return { ok: false, text: 'Некорректная сумма.' };
  if (Math.abs(delta) < 1e-9) return { ok: true };
  const r = cab.run((s) => {
    const f = frozenOf(s, cls);
    if (!f) return { error: 'Резерва нет.' };
    const margin = f.margin + delta;
    if (!(margin > 0)) return { error: 'Выделенная сумма должна быть больше нуля.' };
    const a = closeTrade(s, f.key, { id: freezeId(cls), credit: f.margin, net: 0, exitPrice: f.margin, ts: now() });
    if (a.error) return a;
    return openTrade(a.state, f.key, { id: freezeId(cls), symbol: 'Автоторговля (резерв)', market: cls === 'crypto' ? 'crypto' : 'stock', dir: 'long', margin, fee: 0, qty: 1, price: margin, lev: 1, ts: now() });
  }, { opId: 'autoresize-' + cls + '-' + now() + '-' + Math.random().toString(36).slice(2, 8), now: now() });
  if (r.error && !r.duplicate) return { ok: false, text: r.error };
  return { ok: true };
}
