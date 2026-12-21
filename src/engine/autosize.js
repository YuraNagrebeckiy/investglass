// Размер автоматической сделки: выделенные деньги делятся на свободные места для одновременных сделок.
// Сумма на сделку = свободные деньги / число свободных мест, затем ограничивается диапазоном «от — до». Покупается целое число лотов (или штук), поэтому актив за 90 ₽ уйдёт на 90 ₽, а не на 100 ₽.
// Если один лот дороже доли, но укладывается в максимум и в свободные деньги, берётся один лот (вход не пропускается). Если сделка получилась больше доли, следующим сделкам достаётся меньше.
// Чистые функции без страницы и сети.
const fin = Number.isFinite;
const refuse = (reason, text) => ({ ok: false, reason, text });
const nf = (x) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(x);
const EPS = 1e-9;

// lev: плечо (залог = объём / плечо, комиссия берётся с объёма); min и max относятся к залогу, то есть деньгам из выделенной суммы.
// cash: свободные деньги счёта автоторговли; openCount и maxOpen: занятые места и всего мест; min и max: диапазон суммы входа (0: без ограничения); lot: размер лота (0: дробный объём).
export function slotSize({ cash, openCount = 0, maxOpen = 1, min = 0, max = 0, price, lot = 0, feeRate = 0.001, lev = 1 }) {
  if (!(price > 0)) return refuse('no_price', 'Нет цены для расчёта суммы сделки');
  const L = lev >= 1 ? lev : 1, lo = min > 0 ? min * L : 0, hi = max > 0 ? max * L : Infinity, left = maxOpen - openCount;
  if (hi < lo) return refuse('bad_limits', 'Максимальная сумма входа меньше минимальной');
  if (left < 1) return refuse('max_open', 'Все места для одновременных сделок заняты');
  const budget = cash / (1 / L + feeRate);
  if (!(budget > 0)) return refuse('no_budget', 'Нет свободных денег для позиции');
  const target = Math.min(Math.max(budget / left, lo), hi), unit = lot > 0 ? lot * price : 0;
  if (unit > 0) {
    let units = Math.floor(target / unit + EPS);
    if (units * unit < lo) units = Math.ceil(lo / unit - EPS);
    if (units < 1) units = 1;
    if (units * unit > hi + EPS) units = Math.floor(hi / unit + EPS);
    if (units < 1) return refuse('lot_above_max', `Один лот стоит ${nf(unit)}, это больше максимальной суммы входа ${nf(hi)}`);
    let cut = false;
    if (units * unit > budget + EPS) { units = Math.floor(budget / unit + EPS); cut = true; }
    if (units < 1) return refuse('no_budget', `Не хватает денег даже на один лот: он стоит ${nf(unit)}, свободно ${nf(cash)}`);
    if (cut && units * unit < lo * 0.999) return refuse('cash_below_min', 'Свободных денег меньше минимальной суммы входа');
    return { ok: true, qty: units * lot, notional: units * unit, target, units };
  }
  let qty = target / price;
  if (qty * price > budget) qty = budget / price;
  if (lo > 0 && qty * price < lo * 0.999) return refuse('cash_below_min', 'Свободных денег меньше минимальной суммы входа');
  if (!(qty > 1e-12)) return refuse('no_budget', 'Не хватает свободных денег для позиции');
  return { ok: true, qty, notional: qty * price, target, units: null };
}

// Плюс или минус по открытой позиции на текущую цену: с учётом комиссии входа, оценки комиссии выхода и накопленного фандинга. pct считается от залога (при плече это доходность на залог, как на бирже).
export function markPnl(p, mark) {
  if (!p || !fin(+mark) || !(mark > 0)) return null;
  const d = p.dir === 'short' ? -1 : 1, gross = d * (mark - p.entry) * p.qty, fee = (p.feeIn || 0) + p.qty * mark * (p.feeRate || 0) + (p.funding || 0), abs = gross - fee, base = p.margin > 0 ? p.margin : p.qty * p.entry;
  return { abs, pct: base > 0 ? (abs / base) * 100 : null, gross, fee };
}

// Сколько куплено за всё время текущего счёта (архивные сделки прошлых запусков не считаются), сколько сделок и сколько ещё открыто.
export function totals(positions) {
  const live = (positions || []).filter((p) => !p.archived);
  return { count: live.length, open: live.filter((p) => p.status !== 'closed').length, bought: live.reduce((s, p) => s + p.qty * p.entry, 0) };
}
