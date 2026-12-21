// Автоторговля в «Кабинете»: чистые функции подготовки данных для показа (без страницы и сети).
// Итоги берутся из позиций и счёта виртуального хранилища; контроль целостности: деньги на счёте должны сходиться с позициями.
const fin = Number.isFinite;
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
export const REASON_RU = { stop: 'стоп', tp: 'тейк', stop_gap: 'стоп с гэпом', tp_gap: 'тейк с гэпом', time: 'по времени', manual_close: 'закрыто вручную', liquidation: 'ликвидация', liquidation_gap: 'ликвидация с гэпом' };
const marginOf = (p) => (p.margin > 0 ? p.margin : p.qty * p.entry);

// Позиции прошлых запусков (archived) остаются в хранилище, но в итоги нового счёта не входят.
// Свободные деньги счёта = выделено + результаты закрытых − (сумма входа + комиссия входа) открытых. Отклонение от этого равенства (drift) сигнализирует о потерянной или задвоенной записи.
export function summarize(acc, all) {
  const positions = all.filter((p) => !p.archived);
  const open = positions.filter((p) => p.status !== 'closed');
  const closed = positions.filter((p) => p.status === 'closed').sort((a, b) => (b.exitT || 0) - (a.exitT || 0));
  const invested = sum(open, marginOf), feesOpen = sum(open, (p) => p.feeIn || 0), realized = sum(closed, (p) => (fin(p.net) ? p.net : 0));
  const drift = acc ? acc.cash + invested + feesOpen - acc.budget - realized : null;
  const ok = acc ? Math.abs(drift) <= Math.max(0.01, 1e-6 * Math.abs(acc.budget)) : null;
  return { open, closed, invested, realized, wins: closed.filter((p) => p.net > 0).length, n: closed.length, budget: acc ? acc.budget : null, free: acc ? acc.cash : null, fees: acc ? acc.fees : null, drift, ok };
}
export const openRow = (p) => ({ id: p.id, symbol: p.symbol, name: p.name || p.symbol, dir: p.dir, hz: p.hz, entry: p.entry, qty: p.qty, notional: p.qty * p.entry, margin: marginOf(p), lev: p.lev || 1, liq: p.liq || null, stop: p.stop, tp: p.tp, at: (p.openedAt || p.fillT || 0) * 1000, review: p.status === 'review' });
export const closedRow = (p) => ({ id: p.id, symbol: p.symbol, name: p.name || p.symbol, dir: p.dir, hz: p.hz, entry: p.entry, exit: p.exit, qty: p.qty, net: p.net, pnlR: p.pnlR, reason: REASON_RU[p.exitReason] || p.exitReason || '', at: (p.exitT || 0) * 1000, openedAt: (p.openedAt || p.fillT || 0) * 1000 });
