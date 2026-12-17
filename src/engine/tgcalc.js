// Расчёт для сообщений Telegram: сумма входа, количество, комиссия, прибыль и убыток в валюте актива, грубый диапазон времени. Без сети и браузера.
// Комиссия: акции — тариф ВТБ «Мой онлайн» Базовый (vtb_base) из config/fees.json, крипта — OKX spot taker.
export const BROKER_ID = 'vtb_base';
export function feeFor(market, fees) {
  if (market === 'crypto') {
    const s = fees && fees.crypto && fees.crypto.okx && fees.crypto.okx.spot;
    return { rate: (s && s.taker) || 0.001, label: 'OKX, spot taker', verify: s ? !!s.verify : true };
  }
  const b = fees && Array.isArray(fees.brokers) && fees.brokers.find((x) => x.id === BROKER_ID);
  if (!b) return { rate: 0.0028, label: 'ВТБ «Мой онлайн» Базовый (ставка не загружена, взята запасная)', verify: true };
  return { rate: b.brokerRate + b.exchangeStock, label: 'ВТБ «Мой онлайн» Базовый', verify: !!b.verify };
}
// Сумма идеи: середина диапазона минимум–максимум входа из настроек автоторговли; без диапазона — одна из границ, потом выделенная сумма.
export function midAmount(a) {
  if (!a) return null;
  const mn = +a.min, mx = +a.max, bd = +a.budget;
  if (mn > 0 && mx > 0) return { amount: (mn + mx) / 2, from: `середина диапазона ${mn}–${mx}` };
  if (mx > 0) return { amount: mx, from: `максимум входа ${mx}` };
  if (mn > 0) return { amount: mn, from: `минимум входа ${mn}` };
  if (bd > 0) return { amount: bd, from: `вся выделенная сумма ${bd}` };
  return null;
}
const ok = (x) => Number.isFinite(x) && x > 0;
// lot: бумаг в лоте (для крипты дробное количество: frac=true).
export function position({ dir, entry, stop, tp, amount, rate, lot = 1, frac = false }) {
  if (![entry, stop, tp, amount].every(ok) || !(rate >= 0) || (dir !== 'long' && dir !== 'short')) return { fits: false, why: 'нет данных для расчёта' };
  const unit = entry * lot;
  let qty = frac ? Math.floor((amount / entry) * 1e6) / 1e6 : Math.floor(amount / unit) * lot;
  if (!(qty > 0)) return { fits: false, why: `одна бумага (лот ${lot}) стоит ${unit.toFixed(2)}, больше выделенной суммы ${amount}`, unit };
  const s = dir === 'long' ? 1 : -1, notional = qty * entry, feeIn = notional * rate;
  const at = (p) => { const gross = s * (p - entry) * qty, feeOut = Math.abs(p * qty) * rate, net = gross - feeIn - feeOut; return { price: p, gross, fee: feeIn + feeOut, net, pct: (net / notional) * 100 }; };
  const win = at(tp), loss = at(stop), rr = win.net > 0 && loss.net < 0 ? win.net / -loss.net : null;
  return { fits: true, qty, notional, feeIn, win, loss, rr, rate, left: amount - notional };
}
const UNIT = { '5m': ['мин', 5], '10m': ['мин', 10], '15m': ['мин', 15], '30m': ['мин', 30], '1h': ['ч', 1], '4h': ['ч', 4], '1d': ['торг. дн.', 1], '1w': ['нед.', 1], '1M': ['мес.', 1] };
// Грубый диапазон: нижняя граница — цена идёт на 1 ATR за свечу, верхняя — случайное блуждание (квадрат расстояния в ATR). Это ориентир, не прогноз.
export function timeRange({ entry, tp, atr, tf }) {
  const u = UNIT[tf];
  if (!u || ![entry, tp, atr].every(ok)) return null;
  const d = Math.abs(tp - entry) / atr, lo = Math.max(1, Math.ceil(d)), hi = Math.max(lo + 1, Math.ceil(d * d));
  const f = (n) => Math.round(n * u[1]);
  const [a, b] = [f(lo), f(hi)];
  return { lo: a, hi: b, unit: u[0], bars: [lo, hi], text: `ориентировочно ${a}–${b} ${u[0]} (грубая оценка по ATR, не прогноз)` };
}
