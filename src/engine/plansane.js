// Проверка плана сделки на здравый смысл: стоп и тейк в ATR не должны давать цену ниже нуля, неверную сторону от входа или нереальный ATR.
// ATR в десятки процентов за свечу означает испорченные свечи (выброс, нулевой минимум), а не рынок: такой сигнал не допускается и не показывается идеей.
// Возвращает текст причины или null. Пропущенные поля не проверяются, чтобы функцию можно было вызывать и для неполных результатов.
export const ATR_CAP = { '5m': 0.04, '10m': 0.04, '15m': 0.05, '30m': 0.06, '1h': 0.08, '4h': 0.12, '1d': 0.15, '1w': 0.3, '1M': 0.5 };
export const MAX_STOP_PCT = 0.4;
const fin = Number.isFinite;
const pc = (x) => (x * 100).toFixed(1).replace('.', ',') + ' %';

export function planProblem({ dir, price, stop, tp, atr, tf } = {}) {
  if (!(fin(price) && price > 0)) return null;
  if (fin(atr) && ATR_CAP[tf] && atr / price > ATR_CAP[tf]) return `ATR ${pc(atr / price)} за свечу ${tf} нереально велик (допустимо до ${pc(ATR_CAP[tf])}): свечи актива похожи на испорченные, план не строится`;
  if (fin(tp) && tp <= 0) return `цель ${tp.toFixed(4)} не больше нуля: стоп и цель в ATR не помещаются в цену, план не строится`;
  if (fin(stop) && stop <= 0) return `стоп ${stop.toFixed(4)} не больше нуля, план не строится`;
  if (fin(stop) && Math.abs(stop - price) / price > MAX_STOP_PCT) return `стоп дальше ${pc(MAX_STOP_PCT)} от цены (${pc(Math.abs(stop - price) / price)}), план не строится`;
  if (dir === 'long' && ((fin(stop) && stop >= price) || (fin(tp) && tp <= price))) return 'стоп и цель стоят не с той стороны от входа для Long';
  if (dir === 'short' && ((fin(stop) && stop <= price) || (fin(tp) && tp >= price))) return 'стоп и цель стоят не с той стороны от входа для Short';
  return null;
}
