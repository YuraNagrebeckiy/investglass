// Для некорректных входных данных объём равен нулю, plan.invalid = true, plan.reason объясняет причину.
// rrNet при этом равен 0, чтобы проверка «R:R ниже порога» в интерфейсе сработала и сигнал не считался зелёным.
function invalidPlan(reason, stop, tp) {
  return {
    stop, tp, qty: 0, notional: 0, margin: 0, capped: false,
    feesAtTp: 0, feesAtStop: 0, carry: 0, rewardNet: 0, lossNet: 0,
    rrNet: 0, breakeven: NaN, stopTooCloseToLiq: false, invalid: true, reason,
  };
}

// carryDaily: доля от суммы позиции, которую брокер берёт за каждые сутки переноса (например шорт по акции). Если задана, заменяет расчёт по плечу и ставке займа.
export function riskPlan(p) {
  const o = {
    direction: 'long', entry: 0, atr: 0, equity: 0, riskPct: 1, stopK: 2, tpK: 3,
    leverage: 1, feeRate: 0.001, instrument: 'spot', fundingRate8h: 0, borrowDaily: 0, holdHours: 24, carryDaily: null, ...p,
  };
  const d = o.direction === 'short' ? -1 : 1;
  const stop = o.entry - d * o.stopK * o.atr;
  const tp = o.entry + d * o.tpK * o.atr;
  if (!Number.isFinite(o.entry) || o.entry <= 0) return invalidPlan('нет цены входа', stop, tp);
  if (!Number.isFinite(o.equity) || o.equity <= 0) return invalidPlan('капитал должен быть больше нуля', stop, tp);
  if (!Number.isFinite(o.riskPct) || o.riskPct <= 0) return invalidPlan('риск должен быть больше нуля', stop, tp);
  if (!Number.isFinite(o.atr) || o.atr <= 0) return invalidPlan('ATR недоступен', stop, tp);
  if (!Number.isFinite(o.stopK) || o.stopK <= 0) return invalidPlan('множитель стопа должен быть больше нуля', stop, tp);
  if (d === 1 && stop <= 0) return invalidPlan('стоп уходит в отрицательную цену: уменьшите множитель стопа', stop, tp);
  const stopDist = o.stopK * o.atr;
  const days = o.holdHours / 24;
  let carryFrac;
  if (o.instrument === 'swap') carryFrac = d * o.fundingRate8h * (o.holdHours / 8);
  else if (o.carryDaily != null) carryFrac = Math.max(0, o.carryDaily) * days;
  else carryFrac = Math.max(0, 1 - 1 / o.leverage) * o.borrowDaily * days;
  const perUnitLoss = stopDist + o.entry * o.feeRate + stop * o.feeRate + o.entry * carryFrac;
  const riskAmount = (o.equity * o.riskPct) / 100;
  let qty = perUnitLoss > 0 ? riskAmount / perUnitLoss : 0;
  const maxQty = (o.equity * o.leverage) / o.entry;
  const capped = qty > maxQty;
  if (capped) qty = maxQty;
  const notional = qty * o.entry;
  const feesAtTp = qty * (o.entry + tp) * o.feeRate;
  const feesAtStop = qty * (o.entry + stop) * o.feeRate;
  const carry = notional * carryFrac;
  const rewardNet = qty * o.tpK * o.atr - feesAtTp - carry;
  const lossNet = qty * stopDist + feesAtStop + carry;
  const f = o.feeRate;
  const breakeven = d === 1 ? (o.entry * (1 + f)) / (1 - f) + (o.entry * carryFrac) : (o.entry * (1 - f)) / (1 + f) - (o.entry * carryFrac);
  const liqDist = o.leverage > 1 ? o.entry / o.leverage : Infinity;
  return {
    stop, tp, qty, notional, margin: notional / o.leverage, capped,
    feesAtTp, feesAtStop, carry, rewardNet, lossNet,
    rrNet: lossNet > 0 ? rewardNet / lossNet : NaN,
    breakeven, stopTooCloseToLiq: o.leverage > 1 && stopDist > 0.8 * liqDist,
  };
}
