// Единый источник настроек трёх горизонтов: таймфреймы по ролям, периоды EMA, стоп и тейк в ATR, минимальная прибыль к риску и пороги вердикта.
// Любой модуль (скринер, общий анализ, карточка, торговый план, автоторговля) берёт эти значения отсюда, а не держит свои.
// Роли: primary (основной таймфрейм, голосует), confirm (подтверждение старшего, голосует), entry (младший, уточняет вход и не голосует).
export const HORIZON_KEYS = ['short', 'mid', 'long'];
export const HORIZON_LABEL = { short: 'Краткосрочный', mid: 'Среднесрочный', long: 'Долгосрочный' };
export const TF_SEC = { '5m': 300, '10m': 600, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2678400 };

// Группа источника: crypto (OKX и его запасные источники) или moex (акции, фонды, металлы, валюты Мосбиржи). Облигации отдельная модель, в этом ядре не считаются.
export const groupOf = (market) => ({ crypto: 'crypto', stock: 'moex', stocks: 'moex', fund: 'moex', funds: 'moex', metal: 'moex', metals: 'moex', fx: 'moex', bond: 'bond', bonds: 'bond' }[String(market || '').toLowerCase()] || 'moex');

const ROLES = {
  crypto: { short: { primary: '1h', confirm: '4h', entry: '15m' }, mid: { primary: '4h', confirm: '1d', entry: '1h' }, long: { primary: '1d', confirm: '1w', entry: '1M' } },
  moex: { short: { primary: '1h', confirm: '4h', entry: '10m' }, mid: { primary: '4h', confirm: '1d', entry: '1h' }, long: { primary: '1d', confirm: '1w', entry: '1M' } },
};
// Таймфреймы, которых нет в источнике и которые строятся из более мелких (engine/resample.js). В результате они помечаются как производные.
export const DERIVED = { moex: { '4h': '1h' }, crypto: {} };

const BASE = {
  short: { ema: [9, 21, 50, 200], ema200Required: false, stopK: 1.5, tpK: 3, minRR: 1.5 },
  mid: { ema: [20, 50, 200], ema200Required: true, stopK: 2, tpK: 4, minRR: 1.5 },
  long: { ema: [20, 50, 100, 200], ema200Required: true, stopK: 3, tpK: 7.5, minRR: 1.8 },
};

// Пороги вердикта. Меняются только вместе с версией стратегии.
export const THRESH = { enter: 0.5, strong: 0.8, volMin: 0.5, wPrimary: 2, wConfirm: 1.5, minBars: 35 };
export const CORE_VERSION = 'core-1';

export function horizonSpec(market, hz) {
  const g = groupOf(market);
  if (!BASE[hz]) throw new Error('Неизвестный горизонт: ' + hz);
  if (g === 'bond') return { hz, group: g, unsupported: true, reason: 'Облигации считаются отдельной моделью (доходность, дюрация, купон): ядро технического анализа к ним не применяется.' };
  const roles = ROLES[g][hz];
  return { hz, label: HORIZON_LABEL[hz], group: g, roles, tfs: [roles.primary, roles.confirm, roles.entry], derived: DERIVED[g], rsiOver: g === 'crypto' ? 75 : 70, ...BASE[hz] };
}
