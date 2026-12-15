// Лимиты суммы входа для автоторговли: пользователь задаёт минимальную и максимальную сумму одной сделки.
// Размер по риску считается как раньше (от всего выделенного капитала), затем ограничивается сверху максимумом.
// Если размер получился меньше минимума, вход пропускается: размер вверх не подгоняется, иначе риск был бы выше заданного.
import { openPosition, equity } from './simulator.js';

const fin = Number.isFinite;
const refuse = (reason, text, extra = {}) => ({ ok: false, reason, text, ...extra });

export function openWithLimits(acct, positions, decision, candles, opts = {}) {
  const min = fin(+opts.minNotional) && +opts.minNotional > 0 ? +opts.minNotional : 0;
  const max = fin(+opts.maxNotional) && +opts.maxNotional > 0 ? +opts.maxNotional : Infinity;
  if (max < min) return refuse('bad_limits', 'Максимальная сумма входа меньше минимальной');
  const feeRate = fin(decision.feeRate) ? decision.feeRate : 0.001;
  const openList = positions.filter((p) => p.status !== 'closed');
  const eq = equity(acct, openList);
  if (min > 0 && acct.cash < min * (1 + feeRate)) return refuse('cash_below_min', 'Свободных денег меньше минимальной суммы входа');
  const capCash = Math.min(acct.cash, max * (1 + feeRate));
  const r = openPosition({ ...acct, cash: capCash }, positions, decision, candles, { ...opts, equity: eq, minNotional: min });
  if (!r.ok) return r.reason === 'no_budget' && min > 0 ? refuse('size_below_min', 'Размер по риску меньше минимальной суммы входа, вход пропущен') : r;
  const p = r.position, notional = p.qty * p.entry;
  const account = { ...acct, cash: acct.cash - notional - p.feeIn, fees: acct.fees + p.feeIn };
  const position = { ...p, limits: { min: min || null, max: Number.isFinite(max) ? max : null }, limitedByMax: Number.isFinite(max) && notional >= max * 0.999 };
  return { ok: true, account, position };
}
