// Расчёт позиции и проверки риска для сделки из «Общего анализа». Чистые функции без обращения к странице.
// Два режима проверок. Свои деньги без плеча и покупка (Long): риск на сделку и суммарный риск открытых позиций это предупреждения, вы можете войти хоть на всю сумму,
// жёсткой остаётся только проверка, что хватает свободных денег (капитал минус то, что уже занято открытыми позициями). Торговля с плечом, шорт (бумаги в долг у брокера)
// и включённый «строгий режим» дают жёсткие лимиты: не больше 2 % капитала на сделку и 6 % суммарно по открытым записям.
import { riskPlan } from './risk.js';
import { getSpec } from './specs.js';
import { carryFor } from './margin.js';

export const LIMITS = { maxRiskPct: 2, maxOpenRiskPct: 6 };
const HOLD = { short: 8, mid: 48, long: 24 * 14 };
// Насколько далеко от входа может стоять цель, чтобы идея считалась правдоподобной для горизонта, в процентах от цены.
export const TP_LIMIT = { short: 8, mid: 12, long: 35 };
const HZ_NAME = { short: 'краткосрочно', mid: 'среднесрочно', long: 'долгосрочно' };
export const currencyOf = (market) => (market === 'crypto' ? 'USDT' : '₽');

// Шаг объёма по умолчанию, когда правила инструмента не загружены: для MOEX целое число единиц (размер лота уточняйте у брокера), для крипты по цене монеты.
export const qtyStep = (market, price) => (market === 'crypto' ? (price >= 100 ? 1e-4 : price >= 1 ? 1e-2 : 1) : 1);
export const floorTo = (x, step) => Number((Math.floor(x / step + 1e-9) * step).toFixed(8));

// Правила инструмента spec: { lot: шаг объёма, tick: шаг цены, minQty: минимальный объём, minNotional: минимальная сумма ордера, maxLev: максимальное плечо }. Любое поле может отсутствовать.
export const stepFor = (market, price, spec) => (spec && spec.lot > 0 ? spec.lot : qtyStep(market, price));

// Округление цены до шага: 'down' вниз, 'up' вверх, иначе к ближайшему.
export function roundToTick(x, tick, mode = 'nearest') {
  if (!(tick > 0) || !Number.isFinite(x)) return x;
  const n = x / tick, k = mode === 'down' ? Math.floor(n + 1e-9) : mode === 'up' ? Math.ceil(n - 1e-9) : Math.round(n);
  return Number((k * tick).toFixed(10));
}

// Сумма убытков по открытым записям той же валюты (если нет плана записи, считается по расстоянию до стопа).
export function openRisk(records, market) {
  const cur = currencyOf(market);
  return (records || []).filter((x) => x.status === 'open' && currencyOf(x.market) === cur)
    .reduce((s, x) => s + (x.plan && Number.isFinite(+x.plan.lossNet) ? +x.plan.lossNet : Math.abs(x.price - x.stop) * (+x.qty || 0)), 0);
}

// Деньги, занятые открытыми записями той же валюты: свои деньги в сделке (для записей без плана цена × объём / плечо).
export function openMargin(records, market) {
  const cur = currencyOf(market);
  return (records || []).filter((x) => x.status === 'open' && currencyOf(x.market) === cur)
    .reduce((s, x) => s + (x.plan && Number.isFinite(+x.plan.margin) ? +x.plan.margin : ((+x.price || 0) * (+x.qty || 0)) / Math.max(1, +x.lev || 1)), 0);
}

// Своими деньгами без плеча: покупка (Long) при плече 1 и выключенном строгом режиме. Шорт и любое плечо это заёмные средства.
export const isOwnFunds = (r, lev, strict) => !strict && lev <= 1 && r.dir !== 'short';

// r: результат сканера; o: { equity, riskPct, feeRate, leverage, borrowDaily, open: открытые записи журнала, cfg: { stopK, tpK, minRR }, strict: строгие лимиты принудительно, spec: правила инструмента (если нет, берутся из r.spec, затем из реестра правил),
// carry: { cfg: запись брокера из margin.json или null, nights: число ночей переноса, keyRate } для шорта по акции, фонду или металлу }.
export function buildPosition(r, o) {
  const cfg = o.cfg, lev = Math.max(1, +o.leverage || 1), checks = [], spec = o.spec || r.spec || getSpec(r.market, r.id) || null;
  const own = isOwnFunds(r, lev, !!o.strict), cur = currencyOf(r.market);
  const add = (id, ok, text, hard = true) => checks.push({ id, ok, hard, text });
  // Перенос через ночь платится за непокрытую часть: у шорта это вся позиция, у покупки с плечом только заём брокера.
  const stockCarry = !!o.carry && r.market !== 'crypto' && (r.dir === 'short' || lev > 1);
  const carrySide = r.dir === 'short' ? 'short' : 'long', borrowedShare = r.dir === 'short' ? 1 : 1 - 1 / lev;
  const nights = stockCarry ? Math.max(0, Math.round(+o.carry.nights || 0)) : 0;
  const mkPlan = (carryDaily) => riskPlan({ direction: r.dir, entry: r.price, atr: r.atr, equity: o.equity, riskPct: o.riskPct, stopK: cfg.stopK, tpK: cfg.tpK, leverage: lev, feeRate: o.feeRate, instrument: 'spot', borrowDaily: o.borrowDaily || 0, holdHours: stockCarry ? 24 * nights : HOLD[r.horizon] || 48, carryDaily });
  let plan = mkPlan();
  if (stockCarry && nights > 0 && !plan.invalid) {
    const i0 = carryFor(o.carry.cfg, { side: carrySide, notional: plan.notional * borrowedShare, nights, keyRate: o.carry.keyRate });
    if (i0.known && plan.notional > 0) plan = mkPlan(i0.perNight / plan.notional);
  }
  if (plan.invalid) { add('valid', false, 'Расчёт невозможен: ' + plan.reason + '.'); return { plan, p: plan, qty: 0, checks, ok: false, lossPct: 0, openPct: 0, spec, carryInfo: null, own }; }
  const qty = floorTo(plan.qty, stepFor(r.market, r.price, spec)), k = plan.qty > 0 ? qty / plan.qty : 0;
  const p = { ...plan, qty, notional: plan.notional * k, margin: plan.margin * k, feesAtTp: plan.feesAtTp * k, feesAtStop: plan.feesAtStop * k, carry: plan.carry * k, rewardNet: plan.rewardNet * k, lossNet: plan.lossNet * k };
  const lossPct = (p.lossNet / o.equity) * 100, openAmt = openRisk(o.open, r.market), openPct = ((openAmt + p.lossNet) / o.equity) * 100;
  const usedMargin = openMargin(o.open, r.market), free = o.equity - usedMargin;
  // Цены для заявки: вход к ближайшему шагу, стоп в сторону большего убытка, цель в сторону меньшей прибыли. Риск посчитан по неокруглённым ценам, разница не больше шага цены.
  const long = r.dir !== 'short', tick = spec && spec.tick;
  const levels = tick > 0 ? { entry: roundToTick(r.price, tick), stop: roundToTick(plan.stop, tick, long ? 'down' : 'up'), tp: roundToTick(plan.tp, tick, long ? 'down' : 'up'), tick } : { entry: r.price, stop: plan.stop, tp: plan.tp, tick: null };
  add('qty', qty > 0, qty > 0 ? `Объём ${qty}.` : 'Сумма слишком мала: минимальный объём не помещается в допустимый риск или в капитал.');
  if (spec) {
    if (spec.minQty > 0) add('minQty', qty >= spec.minQty, qty >= spec.minQty ? `Объём не меньше минимального ордера ${spec.minQty}.` : `Объём ${qty} меньше минимального ордера биржи ${spec.minQty}.`);
    if (spec.minNotional > 0) add('minNotional', p.notional >= spec.minNotional, p.notional >= spec.minNotional ? 'Сумма ордера не меньше минимальной.' : `Сумма ордера ${p.notional.toFixed(2)} меньше минимальной ${spec.minNotional}.`);
    if (spec.maxLev > 0) add('maxLev', lev <= spec.maxLev, lev <= spec.maxLev ? `Плечо ${lev} не выше допустимого ${spec.maxLev}.` : `Плечо ${lev} выше допустимого для инструмента ${spec.maxLev}.`);
  } else add('spec', false, 'Размер лота, шаг цены и минимальный ордер не загружены: уточните их у брокера.', false);
  let carryInfo = null;
  if (stockCarry) {
    carryInfo = carryFor(o.carry.cfg, { side: carrySide, notional: p.notional * borrowedShare, nights, keyRate: o.carry.keyRate });
    if (nights === 0) add('carry', true, 'Позиция закрывается в тот же день: плата за перенос на следующий день не берётся.', false);
    else if (carryInfo.known) {
      add('carry', true, `Перенос ${carrySide === 'short' ? 'шорта' : 'заёмных средств'} на ${nights} ноч.: около ${carryInfo.perNight.toFixed(2)} ₽ за сутки, всего около ${carryInfo.total.toFixed(2)} ₽${carryInfo.annual != null ? ' (в пересчёте ' + (carryInfo.annual * 100).toFixed(1) + ' % годовых)' : ''}. Эта плата уже входит в убыток и прибыль.`, false);
      const gross = p.rewardNet + p.feesAtTp + p.carry;
      if (gross > 0 && p.carry > 0.1 * gross) add('carryShare', false, `Перенос съедает ${((p.carry / gross) * 100).toFixed(0)} % прибыли по цели: при долгом удержании такая позиция невыгодна.`, false);
    } else add('carry', false, carryInfo.note, false);
  }
  if (lev > 1) add('borrow', false, r.market === 'crypto'
    ? `Вы торгуете в долг у биржи: занято ${((1 - 1 / lev) * 100).toFixed(0)} % позиции (плечо 1:${lev}). Проценты по займу начисляются каждый час, ставка зависит от монеты. Если маржа падает ниже порога биржи, позиция закрывается принудительно, возможно раньше вашего стопа.`
    : `Вы торгуете в долг у брокера: занято ${((1 - 1 / lev) * 100).toFixed(0)} % позиции (плечо 1:${lev}). Нужна подключённая услуга маржинальной торговли; доступное плечо зависит от категории клиента (КНУР, КСУР, КПУР) и ставки риска бумаги. При падении стоимости портфеля ниже минимальной маржи брокер закрывает позиции принудительно, возможно раньше вашего стопа.`, false);
  const tpPct = (Math.abs(plan.tp - r.price) / r.price) * 100, lim = TP_LIMIT[r.horizon], atrPct = (r.atr / r.price) * 100;
  if (lim) add('target', tpPct <= lim, tpPct <= lim ? `Цель в ${tpPct.toFixed(1)} % от входа: для режима «${HZ_NAME[r.horizon]}» это правдоподобно.` : `Цель в ${tpPct.toFixed(1)} % от входа слишком далеко для режима «${HZ_NAME[r.horizon]}» (обычно не больше ${lim} %). Вероятно, размах цены (ATR ${atrPct.toFixed(1)} % за свечу) завышен разрывами или малой ликвидностью. Проверьте график, прежде чем входить.`, false);
  if (own) {
    // Свои деньги без плеча: сколько вы можете потерять по стопу это ваше решение, поэтому проверки риска только предупреждают.
    add('lossPct', lossPct <= LIMITS.maxRiskPct * 1.01 + 1e-9, lossPct <= LIMITS.maxRiskPct * 1.01 + 1e-9 ? `Убыток по стопу с комиссиями ${lossPct.toFixed(2)} % капитала: в пределах осторожных ${LIMITS.maxRiskPct} %.` : `Убыток по стопу с комиссиями ${lossPct.toFixed(2)} % капитала. Это выше осторожных ${LIMITS.maxRiskPct} % на сделку, но вы торгуете своими деньгами без плеча, поэтому это предупреждение, а не запрет.`, false);
    add('openRisk', openPct <= LIMITS.maxOpenRiskPct + 1e-9, openPct <= LIMITS.maxOpenRiskPct + 1e-9 ? `Суммарный риск открытых позиций с новой ${openPct.toFixed(2)} % капитала (осторожный предел ${LIMITS.maxOpenRiskPct} %).` : `Если сработают стопы всех открытых позиций и этой, вы потеряете ${openPct.toFixed(2)} % капитала (уже открыто ${((openAmt / o.equity) * 100).toFixed(2)} %, новая добавит ${lossPct.toFixed(2)} %). Осторожный предел ${LIMITS.maxOpenRiskPct} %; со своими деньгами без плеча это предупреждение.`, false);
  } else {
    add('riskCap', o.riskPct <= LIMITS.maxRiskPct, o.riskPct <= LIMITS.maxRiskPct ? `Риск на сделку ${o.riskPct} % не выше лимита ${LIMITS.maxRiskPct} %.` : `Риск на сделку ${o.riskPct} % выше жёсткого лимита ${LIMITS.maxRiskPct} %${lev > 1 ? ' (торговля с плечом)' : r.dir === 'short' ? ' (шорт: бумаги в долг у брокера)' : ' (включён строгий режим)'}.`);
    add('lossPct', lossPct <= LIMITS.maxRiskPct * 1.01 + 1e-9, `Максимальный убыток вместе с комиссиями ${lossPct.toFixed(2)} % капитала (лимит ${LIMITS.maxRiskPct} %).`);
    add('openRisk', openPct <= LIMITS.maxOpenRiskPct + 1e-9, openPct <= LIMITS.maxOpenRiskPct + 1e-9 ? `Суммарный риск открытых позиций с новой ${openPct.toFixed(2)} % капитала (лимит ${LIMITS.maxOpenRiskPct} %).` : `Суммарный риск открытых позиций с новой ${openPct.toFixed(2)} % капитала (лимит ${LIMITS.maxOpenRiskPct} %): уже открыто ${((openAmt / o.equity) * 100).toFixed(2)} %, новая добавит ${lossPct.toFixed(2)} %.`);
  }
  add('capital', p.margin <= o.equity + 1e-9, p.margin <= o.equity + 1e-9 ? 'Позиция помещается в капитал.' : 'Позиция не помещается в капитал.');
  add('freeFunds', p.margin <= free + 1e-9, p.margin <= free + 1e-9 ? `Свободных денег хватает: нужно ${p.margin.toFixed(2)} ${cur}, свободно ${Math.max(0, free).toFixed(2)} ${cur}.` : `Не хватает свободных денег: нужно ${p.margin.toFixed(2)} ${cur}, свободно ${Math.max(0, free).toFixed(2)} ${cur} (капитал ${o.equity} минус ${usedMargin.toFixed(2)} в открытых позициях). Закройте позицию в журнале или уменьшите объём.`);
  add('rr', plan.rrNet >= cfg.minRR, `Прибыль к риску после комиссий ${Number.isFinite(plan.rrNet) ? plan.rrNet.toFixed(2) : '—'} (нужно не меньше ${cfg.minRR}).`);
  const dup = (o.open || []).some((x) => x.status === 'open' && x.symbol === r.id && x.dir === r.dir);
  add('dup', !dup, dup ? 'По этому активу уже есть открытая позиция в том же направлении.' : 'Дублирующей открытой позиции нет.');
  if (plan.stopTooCloseToLiq) add('liq', false, 'Стоп слишком близок к цене ликвидации при таком плече: уменьшите плечо.');
  if (r.needMargin) add('margin', false, 'Short по этому активу требует маржинальной торговли у брокера.', false);
  if (plan.capped) add('capped', false, own ? 'Объём ограничен размером свободного капитала: вы входите на всю сумму, реальный убыток по стопу равен расстоянию до стопа.' : 'Объём ограничен размером капитала: риск меньше заданного.', false);
  return { plan, p, qty, checks, ok: qty > 0 && checks.filter((c) => c.hard).every((c) => c.ok), lossPct, openPct, levels, spec, carryInfo, own, free };
}
