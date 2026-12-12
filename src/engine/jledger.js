// Связь журнала сделок и счёта: покупка из журнала резервирует деньги на счёте, закрытие возвращает их с результатом.
// Чистая функция reconcile: читает записи журнала, проводит недостающие операции через общее хранилище и помечает записи (rec.ledger).
// Повторный запуск ничего не меняет: у каждой операции постоянный номер (jopen-<id>, jclose-<id>).
import { openTrade, closeTrade, accountFor, cashCur } from './tradeops.js';

// Записи журнала, созданные до подключения счёта, не трогаем: у них нет проведённых денег.
export const LEDGER_FROM = Date.parse('2026-12-12T15:30:00Z');

export function recPlan(rec, feeRateOf) {
  const qty = +rec.qty, price = +rec.price, lev = +rec.lev || 1;
  const margin = rec.plan && +rec.plan.margin > 0 ? +rec.plan.margin : (qty * price) / lev;
  const fee = (feeRateOf ? feeRateOf(rec) : 0.001) * qty * price;
  if (!(qty > 0) || !(price > 0) || !(margin > 0)) return null;
  return { qty, price, lev, margin, fee };
}

export function reconcile({ store, read, write, resultOf, feeRateOf, now = Date.now }) {
  const recs = read(), out = { opened: [], closed: [], rejected: [] };
  let changed = false;
  const keep = [];
  for (const rec of recs) {
    const mark = (o) => { rec.ledger = { ...(rec.ledger || {}), ...o }; changed = true; };
    if (!(rec.id >= LEDGER_FROM) || (rec.ledger && rec.ledger.skip)) { keep.push(rec); continue; }
    if (rec.status === 'open' && !(rec.ledger && rec.ledger.opened)) {
      if (now() - rec.id < 800) { keep.push(rec); continue; }
      const plan = recPlan(rec, feeRateOf);
      if (!plan) { mark({ skip: 'нет данных плана' }); keep.push(rec); continue; }
      let acc = null;
      const r = store.run((s) => {
        acc = accountFor(s, { market: rec.market, broker: rec.broker });
        if (!acc) return { error: rec.market === 'crypto' ? 'Брокер по крипте не добавлен в «Кабинете».' : 'Брокер Мосбиржи не добавлен в «Кабинете».' };
        return openTrade(s, acc.key, { id: String(rec.id), symbol: rec.symbol, market: rec.market, dir: rec.dir, margin: plan.margin, fee: plan.fee, qty: plan.qty, price: plan.price, lev: plan.lev, ts: Date.parse(rec.ts) || now() });
      }, { opId: 'jopen-' + rec.id, now: now() });
      if (r.error && !r.duplicate) { out.rejected.push({ id: rec.id, symbol: rec.symbol, rec, text: `Покупка ${rec.symbol} не проведена и убрана из журнала. ${r.error}` }); changed = true; continue; }
      mark({ key: acc && acc.key, cur: cashCur(rec.market), opened: true, margin: plan.margin, fee: plan.fee });
      out.opened.push(rec.id);
    } else if (rec.status === 'closed' && rec.ledger && rec.ledger.opened && !rec.ledger.closed) {
      const res = resultOf(rec);
      if (!res) { mark({ closeError: 'нет данных для результата' }); keep.push(rec); continue; }
      const r = store.run((s) => {
        const b = s.brokers.find((x) => x.key === rec.ledger.key), pos = b && b.positions && b.positions[String(rec.id)];
        if (!pos) return { error: 'Позиция на счёте не найдена.', missing: true };
        return closeTrade(s, rec.ledger.key, { id: String(rec.id), credit: pos.margin + res.net + pos.fee, net: res.net, exitPrice: rec.exit, ts: Date.parse(rec.exitTs) || now() });
      }, { opId: 'jclose-' + rec.id, now: now() });
      if (r.error && !r.duplicate && !r.missing) { mark({ closeError: r.error }); keep.push(rec); continue; }
      mark({ closed: true, closeError: undefined });
      out.closed.push(rec.id);
    }
    keep.push(rec);
  }
  if (changed) write(keep);
  return out;
}
