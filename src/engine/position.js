// Расчёт позиции и жёсткие проверки риска для сделки из «Общего анализа». Чистые функции без обращения к странице.
// Лимиты не обходятся: если хотя бы одна жёсткая проверка не пройдена, запись в журнал недоступна.
import { riskPlan } from './risk.js';

export const LIMITS = { maxRiskPct: 2, maxOpenRiskPct: 6 };
const HOLD = { short: 8, mid: 48, long: 24 * 14 };
export const currencyOf = (market) => (market === 'crypto' ? 'USDT' : '₽');

// Шаг объёма: для MOEX целое число единиц (размер лота уточняйте у брокера), для крипты по цене монеты.
export const qtyStep = (market, price) => (market === 'crypto' ? (price >= 100 ? 1e-4 : price >= 1 ? 1e-2 : 1) : 1);
export const floorTo = (x, step) => Number((Math.floor(x / step + 1e-9) * step).toFixed(8));

// Сумма убытков по открытым записям той же валюты (если нет плана записи, считается по расстоянию до стопа).
export function openRisk(records, market) {
  const cur = currencyOf(market);
  return (records || []).filter((x) => x.status === 'open' && currencyOf(x.market) === cur)
    .reduce((s, x) => s + (x.plan && Number.isFinite(+x.plan.lossNet) ? +x.plan.lossNet : Math.abs(x.price - x.stop) * (+x.qty || 0)), 0);
}

// r: результат сканера; o: { equity, riskPct, feeRate, leverage, borrowDaily, open: открытые записи журнала, cfg: { stopK, tpK, minRR } }.
export function buildPosition(r, o) {
  const cfg = o.cfg, lev = Math.max(1, +o.leverage || 1), checks = [];
  const add = (id, ok, text, hard = true) => checks.push({ id, ok, hard, text });
  const plan = riskPlan({ direction: r.dir, entry: r.price, atr: r.atr, equity: o.equity, riskPct: o.riskPct, stopK: cfg.stopK, tpK: cfg.tpK, leverage: lev, feeRate: o.feeRate, instrument: 'spot', borrowDaily: o.borrowDaily || 0, holdHours: HOLD[r.horizon] || 48 });
  if (plan.invalid) { add('valid', false, 'Расчёт невозможен: ' + plan.reason + '.'); return { plan, p: plan, qty: 0, checks, ok: false, lossPct: 0, openPct: 0 }; }
  const qty = floorTo(plan.qty, qtyStep(r.market, r.price)), k = plan.qty > 0 ? qty / plan.qty : 0;
  const p = { ...plan, qty, notional: plan.notional * k, margin: plan.margin * k, feesAtTp: plan.feesAtTp * k, feesAtStop: plan.feesAtStop * k, carry: plan.carry * k, rewardNet: plan.rewardNet * k, lossNet: plan.lossNet * k };
  const lossPct = (p.lossNet / o.equity) * 100, openAmt = openRisk(o.open, r.market), openPct = ((openAmt + p.lossNet) / o.equity) * 100;
  add('qty', qty > 0, qty > 0 ? `Объём ${qty}.` : 'Сумма слишком мала: минимальный объём не помещается в допустимый риск или в капитал.');
  add('riskCap', o.riskPct <= LIMITS.maxRiskPct, o.riskPct <= LIMITS.maxRiskPct ? `Риск на сделку ${o.riskPct} % не выше лимита ${LIMITS.maxRiskPct} %.` : `Риск на сделку ${o.riskPct} % выше жёсткого лимита ${LIMITS.maxRiskPct} %.`);
  add('lossPct', lossPct <= LIMITS.maxRiskPct * 1.01 + 1e-9, `Максимальный убыток вместе с комиссиями ${lossPct.toFixed(2)} % капитала (лимит ${LIMITS.maxRiskPct} %).`);
  add('capital', p.margin <= o.equity + 1e-9, p.margin <= o.equity + 1e-9 ? 'Позиция помещается в капитал.' : 'Позиция не помещается в капитал.');
  add('rr', plan.rrNet >= cfg.minRR, `Прибыль к риску после комиссий ${Number.isFinite(plan.rrNet) ? plan.rrNet.toFixed(2) : '—'} (нужно не меньше ${cfg.minRR}).`);
  add('openRisk', openPct <= LIMITS.maxOpenRiskPct + 1e-9, `Суммарный риск открытых позиций с новой ${openPct.toFixed(2)} % капитала (лимит ${LIMITS.maxOpenRiskPct} %).`);
  const dup = (o.open || []).some((x) => x.status === 'open' && x.symbol === r.id && x.dir === r.dir);
  add('dup', !dup, dup ? 'По этому активу уже есть открытая позиция в том же направлении.' : 'Дублирующей открытой позиции нет.');
  if (plan.stopTooCloseToLiq) add('liq', false, 'Стоп слишком близок к цене ликвидации при таком плече: уменьшите плечо.');
  if (r.needMargin) add('margin', false, 'Short по этому активу требует маржинальной торговли у брокера.', false);
  if (plan.capped) add('capped', false, 'Объём ограничен размером капитала: риск меньше заданного.', false);
  return { plan, p, qty, checks, ok: qty > 0 && checks.filter((c) => c.hard).every((c) => c.ok), lossPct, openPct };
}
