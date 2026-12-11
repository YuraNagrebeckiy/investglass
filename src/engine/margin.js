// Плата брокера за перенос непокрытой позиции (шорт или заём) через ночь. Чистые функции, ставки берутся из config/margin.json.
// Внутри торгового дня перенос у брокеров обычно бесплатен, поэтому при нуле ночей плата равна нулю.
export const NIGHTS = { short: 0, mid: 2, long: 14 };

// Плата за сутки по ступеням: { upTo, fee } (фиксированная сумма) или { upTo, pct } (доля от суммы); последняя ступень без верхней границы (upTo: null).
export function tierFee(tiers, notional) {
  for (const t of tiers || []) if (t.upTo == null || notional <= t.upTo) return t.fee != null ? t.fee : notional * (t.pct || 0);
  return 0;
}

// cfg: запись брокера из margin.json или null; side: 'short' или 'long'; notional: сумма непокрытой позиции; nights: число ночей; keyRate: ключевая ставка в процентах.
export function carryFor(cfg, { side = 'short', notional = 0, nights = 0, keyRate = null } = {}) {
  const n = Math.max(0, Math.round(+nights || 0));
  const base = { nights: n, perNight: 0, total: 0, annual: null, known: false, kind: 'none', free: n === 0, note: '' };
  if (!cfg) return { ...base, note: 'Ставка переноса для этого тарифа не загружена: уточните её у брокера. По обзорам она составляет примерно 10–25 % годовых, внутри дня перенос бесплатен.' };
  if (!(notional > 0)) return { ...base, known: true, kind: 'pct', note: '' };
  if (Array.isArray(cfg.tiers) && cfg.tiers.length) {
    const fee = tierFee(cfg.tiers, notional);
    return { ...base, known: true, kind: 'tier', perNight: fee, total: fee * n, annual: (fee * 365) / notional, note: 'Фиксированная плата за сутки по ступеням, считается за каждый календарный день, включая выходные.' };
  }
  let annual = null;
  if (side === 'short') annual = Number.isFinite(cfg.shortYear) ? cfg.shortYear : null;
  else annual = Number.isFinite(cfg.longYear) ? cfg.longYear : (Number.isFinite(cfg.longOverKey) && Number.isFinite(keyRate) ? keyRate / 100 + cfg.longOverKey : null);
  if (annual == null) return { ...base, note: 'Ставка переноса для этого направления не загружена: уточните её у брокера.' };
  const perNight = (notional * annual) / 365;
  return { ...base, known: true, kind: 'pct', perNight, total: perNight * n, annual, note: 'Плата начисляется за сутки по годовой ставке: сумма × ставка / 365.' };
}
