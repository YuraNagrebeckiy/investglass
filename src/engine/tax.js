// Налог на доход от сделок: ставки берутся из config/tax.json, а налоговая база за год из закрытых сделок журнала.
// Чистые функции без обращения к странице. Расчёт ориентировочный: не учитываются дивиденды, купоны, другие счета, вычеты, ИИС и льготы.
const TAXED = new Set(['stock', 'fund']);

// Налог с накопленной базы x по ступеням: [{ upTo, rate }], последняя ступень без верхней границы (upTo: null).
export function taxOn(brackets, x) {
  if (!(x > 0)) return 0;
  let prev = 0, sum = 0;
  for (const b of brackets) {
    const top = b.upTo == null ? Infinity : b.upTo;
    if (x > prev) sum += (Math.min(x, top) - prev) * b.rate;
    prev = top;
    if (x <= top) break;
  }
  return sum;
}

// Результат закрытых сделок журнала по Мосбирже (кроме крипты) за год в рублях; убытки засчитываются против прибыли.
export function yearBase(records, year, net) {
  return (records || []).filter((r) => r.status === 'closed' && r.market !== 'crypto' && String(r.exitTs || '').slice(0, 4) === String(year))
    .reduce((s, r) => s + (Number(net(r)) || 0), 0);
}

// НДФЛ с прибыли gain при накопленной базе base (убыток в базе сначала гасится прибылью).
export function ndfl(brackets, base, gain) {
  if (!(gain > 0)) return { tax: 0, rate: 0 };
  const before = Math.max(0, base), tax = taxOn(brackets, Math.max(0, base + gain)) - taxOn(brackets, before);
  const taxable = Math.max(0, base + gain) - before;
  return { tax, rate: taxable > 0 ? tax / taxable : 0 };
}

// market: рынок записи сканера (stock, fund, metal, fx, crypto); rewardNet: прибыль по цели после комиссий в валюте сделки.
export function taxPlan({ market, rewardNet, records, cfg, net, now = new Date() }) {
  const year = now.getUTCFullYear();
  if (!cfg || !cfg.securities) return { kind: 'none', tax: 0, rate: 0, base: 0, year, text: 'Справочник налогов недоступен: налог не рассчитан.' };
  if (!TAXED.has(market)) return { kind: 'self', tax: 0, rate: 0, base: 0, year, text: market === 'crypto' ? cfg.crypto : cfg.nonSecurities };
  const base = yearBase(records, year, net), r = ndfl(cfg.securities.brackets, base, rewardNet);
  return { kind: 'ndfl', tax: r.tax, rate: r.rate, base, year, marginal: taxOn(cfg.securities.brackets, base + 1) - taxOn(cfg.securities.brackets, base) || cfg.securities.brackets[0].rate, text: '' };
}
