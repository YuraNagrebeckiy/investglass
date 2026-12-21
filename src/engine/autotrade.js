// Лимиты суммы входа для автоторговли: пользователь задаёт минимальную и максимальную сумму одной сделки.
// Режим по умолчанию (риск): размер считается от риска на сделку и ограничивается сверху максимумом; если размер меньше минимума, вход пропускается.
// Режим slots: выделенные деньги делятся на число свободных мест для одновременных сделок, берётся целое число лотов, вход по минимуму не пропускается (см. autosize.js).
import { openPosition, equity } from './simulator.js';
import { slotSize } from './autosize.js';

const fin = Number.isFinite;
const refuse = (reason, text, extra = {}) => ({ ok: false, reason, text, ...extra });

// Размер по слотам: стоп и тейк по плану ядра, объём по доле свободных денег. Комиссия входа и риск (для R) пересчитываются под итоговый объём.
function bySlots(acct, positions, decision, candles, opts, min, max, eq, openList) {
  const base = openPosition(acct, positions, decision, candles, { ...opts, equity: eq, minNotional: 0 });
  if (!base.ok) return base;
  const p = base.position;
  const s = slotSize({ cash: acct.cash, openCount: openList.length, maxOpen: opts.maxOpen, min, max: fin(max) ? max : 0, price: p.entry, lot: opts.lot, feeRate: p.feeRate });
  if (!s.ok) return refuse(s.reason, s.text);
  const notional = s.qty * p.entry, feeIn = notional * p.feeRate;
  const position = { ...p, qty: s.qty, feeIn, capped: false, riskAmount: s.qty * Math.abs(p.entry - p.stop), sizing: 'slots', slot: s.target, lot: opts.lot || null, limits: { min: min || null, max: fin(max) ? max : null }, limitedByMax: fin(max) && notional >= max * 0.999 };
  return { ok: true, account: { ...acct, cash: acct.cash - notional - feeIn, fees: acct.fees + feeIn }, position };
}

export function openWithLimits(acct, positions, decision, candles, opts = {}) {
  const min = fin(+opts.minNotional) && +opts.minNotional > 0 ? +opts.minNotional : 0;
  const max = fin(+opts.maxNotional) && +opts.maxNotional > 0 ? +opts.maxNotional : Infinity;
  if (max < min) return refuse('bad_limits', 'Максимальная сумма входа меньше минимальной');
  const feeRate = fin(decision.feeRate) ? decision.feeRate : 0.001;
  const openList = positions.filter((p) => p.status !== 'closed');
  const eq = equity(acct, openList);
  if (opts.sizing === 'slots') return bySlots(acct, positions, decision, candles, opts, min, max, eq, openList);
  if (min > 0 && acct.cash < min * (1 + feeRate)) return refuse('cash_below_min', 'Свободных денег меньше минимальной суммы входа');
  const capCash = Math.min(acct.cash, max * (1 + feeRate));
  const r = openPosition({ ...acct, cash: capCash }, positions, decision, candles, { ...opts, equity: eq, minNotional: min });
  if (!r.ok) return r.reason === 'no_budget' && min > 0 ? refuse('size_below_min', 'Размер по риску меньше минимальной суммы входа, вход пропущен') : r;
  const p = r.position, notional = p.qty * p.entry;
  const account = { ...acct, cash: acct.cash - notional - p.feeIn, fees: acct.fees + p.feeIn };
  const position = { ...p, limits: { min: min || null, max: Number.isFinite(max) ? max : null }, limitedByMax: Number.isFinite(max) && notional >= max * 0.999 };
  return { ok: true, account, position };
}
