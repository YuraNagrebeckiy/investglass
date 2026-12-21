// Виртуальное исполнение сделок: чистые функции без хранилища и интерфейса. Деньги не настоящие, расчёт идёт по закрытым свечам.
// Правила исполнения (все допущения записываются в позицию, поэтому результат можно перепроверить):
// 1. Вход по цене открытия первой свечи после свечи сигнала, плюс проскальзывание против сделки.
// 2. Стоп и тейк проверяются по максимуму и минимуму каждой свечи, начиная со свечи входа. Если в одной свече задеты оба, считается стоп.
// 3. Гэп: если свеча открылась за стопом, выход по цене открытия (хуже стопа), если за тейком, по цене открытия (лучше тейка). На свече входа гэпов нет.
// 4. Стоп это рыночный выход и получает проскальзывание, тейк лимитный и проскальзывания не получает.
// 5. Недоступная история не додумывается: если свечи не доходят до последней проверенной, позиция получает статус review.
// 6. Плечо (крипта, бессрочный контракт на изолированной марже, как на бирже): залог = объём / плечо, комиссия берётся с объёма. Ликвидация, когда остаток залога
//    с учётом результата не покрывает поддерживающую маржу и комиссию закрытия; при ликвидации теряется весь залог. Каждые 8 часов (00:00, 08:00, 16:00 UTC) начисляется фандинг:
//    при положительной ставке лонг платит, шорт получает. Что ликвидация и стоп в одной свече: срабатывает та цена, до которой движение доходит раньше.
import { riskPlan } from './risk.js';

export const SIM_VERSION = 'sim-1';
export const DEFAULTS = { slip: 0.0005, riskPct: 1, allowShort: false, maxHoldBars: null };
export const MMR = 0.005, FUNDING_DEFAULT = 0.0001, FUNDING_STEP = 8 * 3600;
const fin = Number.isFinite;

export const signalKey = (s) => `${s.market}:${s.id}:${s.hz}:${s.dir}:${s.signalT}`;
export const assetKey = (market, id, dir) => `${market}:${id}:${dir}`;
// Деньги, заложенные в позицию: у позиций с плечом это залог, у остальных вся сумма входа.
export const marginOf = (p) => (p && p.margin > 0 ? p.margin : p.qty * p.entry);

export const newAccount = (budget, { currency = 'USDT', now = Date.now(), id = 'main' } = {}) => ({ id, currency, budget, cash: budget, realized: 0, fees: 0, createdAt: now, version: SIM_VERSION });

// Цена ликвидации на изолированной марже: остаток залога = поддерживающая маржа + комиссия закрытия.
export function liqPrice({ dir, entry, qty, margin, feeIn, feeRate, mmr = MMR }) {
  return dir === 'short' ? (margin + entry * qty - feeIn) / (qty * (1 + mmr + feeRate)) : (entry * qty - margin + feeIn) / (qty * (1 - mmr - feeRate));
}

// Оценка капитала: свободные деньги плюс залог и результат открытых позиций по текущим ценам (priceOf(позиция), без цены берётся цена входа).
export function equity(acct, open, priceOf = () => NaN) {
  return acct.cash + open.reduce((s, p) => {
    const px = fin(priceOf(p)) ? priceOf(p) : p.entry, d = p.dir === 'short' ? -1 : 1;
    return s + marginOf(p) + d * p.qty * (px - p.entry);
  }, 0);
}

const reject = (reason, text, extra = {}) => ({ ok: false, reason, text, ...extra });

// decision: { market, id, name, hz, dir, signalT, plan: { atr, stopK, tpK, tf }, analysis: { core, signature, verdict, strength }, feeRate }
export function openPosition(acct, positions, decision, candles, opts = {}) {
  const o = { ...DEFAULTS, ...opts }, d = decision.dir === 'short' ? -1 : 1, key = decision.key || signalKey(decision);
  if (d === -1 && !o.allowShort) return reject('short_disabled', 'Short выключен в настройках автоторговли');
  if (positions.some((p) => p.id === key)) return reject('duplicate', 'Сделка по этому сигналу уже была открыта');
  const ak = assetKey(decision.market, decision.id, decision.dir);
  if (positions.some((p) => p.status !== 'closed' && p.assetKey === ak)) return reject('already_open', 'По этому активу и направлению уже есть открытая позиция');
  const pl = decision.plan || {};
  if (!(pl.atr > 0) || !(pl.stopK > 0) || !(pl.tpK > 0)) return reject('bad_plan', 'В плане нет ATR, стопа или тейка');
  const sorted = [...candles].sort((a, b) => a.t - b.t), idx = sorted.findIndex((c) => c.t > decision.signalT);
  if (idx < 0) return reject('no_fill_candle', 'Свеча входа ещё не закрылась', { pending: true });
  if (!(acct.cash > 0)) return reject('no_budget', 'Нет свободных денег для позиции');
  const fc = sorted[idx], entry = fc.o * (1 + d * o.slip), feeRate = fin(decision.feeRate) ? decision.feeRate : 0.001;
  const openList = positions.filter((p) => p.status !== 'closed');
  const eq = fin(opts.equity) ? opts.equity : equity(acct, openList);
  const rp = riskPlan({ direction: decision.dir, entry, atr: pl.atr, equity: eq, riskPct: o.riskPct, stopK: pl.stopK, tpK: pl.tpK, leverage: 1, feeRate });
  if (rp.invalid) return reject('bad_plan', rp.reason);
  let qty = rp.qty;
  const maxByCash = acct.cash / (entry * (1 + feeRate));
  const capped = qty > maxByCash;
  if (capped) qty = maxByCash;
  if (!(qty > 1e-12) || qty * entry < (o.minNotional || 0)) return reject('no_budget', 'Не хватает свободных денег для позиции');
  const feeIn = qty * entry * feeRate;
  const position = {
    id: key, assetKey: ak, status: 'open', market: decision.market, symbol: decision.id, name: decision.name || decision.id, hz: decision.hz, dir: decision.dir,
    signalT: decision.signalT, fillT: fc.t, openedAt: fc.t, lastT: sorted[idx - 1] ? sorted[idx - 1].t : decision.signalT, bars: 0, tf: pl.tf,
    entry, qty, stop: rp.stop, tp: rp.tp, stop0: rp.stop, tp0: rp.tp, atr: pl.atr, stopK: pl.stopK, tpK: pl.tpK, feeRate, feeIn, capped,
    riskAmount: (eq * o.riskPct) / 100, analysis: decision.analysis || null,
    assumptions: { sim: SIM_VERSION, slip: o.slip, riskPct: o.riskPct, maxHoldBars: o.maxHoldBars, fill: 'open следующей свечи', stopFirst: true, lotStepApplied: false },
  };
  const account = { ...acct, cash: acct.cash - qty * entry - feeIn, fees: acct.fees + feeIn };
  return { ok: true, account, position };
}

// Прокрутка позиции по закрытым свечам. Можно вызывать после любой паузы: все свечи после lastT будут обработаны по порядку.
export function advance(pos, candles, opts = {}) {
  if (pos.status === 'closed') return { position: pos, closed: false, events: [] };
  const o = { ...DEFAULTS, ...opts, ...(pos.assumptions || {}) }, slip = pos.assumptions ? pos.assumptions.slip : o.slip, d = pos.dir === 'short' ? -1 : 1;
  const cs = [...candles].sort((a, b) => a.t - b.t), events = [];
  if (cs.length && cs[0].t > pos.lastT && pos.lastT !== pos.signalT && !cs.some((c) => c.t === pos.lastT)) {
    const p = { ...pos, status: 'review', review: 'История свечей не доходит до последней проверенной свечи: исход мог быть пропущен, нужна проверка вручную' };
    return { position: p, closed: false, events: [{ type: 'review', t: cs[0].t }] };
  }
  let p = { ...pos };
  if (p.status === 'review') p.status = 'open';
  const lev = p.lev || 1;
  for (const c of cs) {
    if (c.t <= p.lastT) continue;
    const isFill = c.t === p.fillT, hitStop = d === 1 ? c.l <= p.stop : c.h >= p.stop, hitTp = d === 1 ? c.h >= p.tp : c.l <= p.tp;
    const gapStop = !isFill && (d === 1 ? c.o <= p.stop : c.o >= p.stop), gapTp = !isFill && (d === 1 ? c.o >= p.tp : c.o <= p.tp);
    if (lev > 1 && p.fundingRate8h && p.lastT > 0) {
      const n = Math.floor(c.t / FUNDING_STEP) - Math.floor(p.lastT / FUNDING_STEP);
      if (n > 0) p.funding = (p.funding || 0) + n * d * p.fundingRate8h * p.qty * c.o;
    }
    const liqHit = lev > 1 && fin(p.liq) && (d === 1 ? c.l <= p.liq : c.h >= p.liq);
    const liqGap = liqHit && !isFill && (d === 1 ? c.o <= p.liq : c.o >= p.liq);
    const liqFirst = lev > 1 && fin(p.liq) && (d === 1 ? p.liq >= p.stop : p.liq <= p.stop);
    p.bars += 1; p.lastT = c.t;
    let exit = null, reason = null;
    if (liqGap) { exit = c.o; reason = 'liquidation_gap'; }
    else if (gapStop) { exit = c.o * (1 - d * slip); reason = 'stop_gap'; }
    else if (gapTp) { exit = c.o; reason = 'tp_gap'; }
    else if (liqHit && liqFirst) { exit = p.liq; reason = 'liquidation'; }
    else if (hitStop) { exit = p.stop * (1 - d * slip); reason = 'stop'; }
    else if (hitTp) { exit = p.tp; reason = 'tp'; }
    else if (o.maxHoldBars && p.bars >= o.maxHoldBars) { exit = c.c * (1 - d * slip); reason = 'time'; }
    if (exit != null) {
      const fund = p.funding || 0, liquidated = reason.startsWith('liquidation');
      let gross = d * (exit - p.entry) * p.qty, feeOut = p.qty * exit * p.feeRate, net = gross - p.feeIn - feeOut - fund;
      if (liquidated) { feeOut = 0; net = -marginOf(p) - p.feeIn; gross = net + p.feeIn; } else if (lev > 1) net = Math.max(net, -marginOf(p) - p.feeIn);
      p = { ...p, status: 'closed', exit, exitT: c.t, exitReason: reason, gross, feeOut, net, pnlR: p.riskAmount > 0 ? net / p.riskAmount : null };
      events.push({ type: reason, t: c.t, price: exit });
      return { position: p, closed: true, events };
    }
  }
  return { position: p, closed: false, events };
}

// Возврат денег на счёт после закрытия позиции: залог плюс итог плюс комиссия входа (она уже учтена в итоге). Фандинг входит в итог и в «комиссии».
export function settle(acct, pos) {
  const back = marginOf(pos) + pos.net + pos.feeIn;
  return { ...acct, cash: acct.cash + back, realized: acct.realized + pos.net, fees: acct.fees + pos.feeOut + (pos.funding || 0) };
}
