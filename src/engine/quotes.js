// Метаданные курса и описание сделки для окна подтверждения. Без побочных эффектов.
// Курс считается биржевым, только если источник это инструмент Мосбиржи (например USDRUBF) без пометок о копии, снимке, ЦБ или таблице.
const r2 = (x) => Math.round(x * 100) / 100;
const LIVE = /^(USD|EUR|CNY)RUB(F|_TOM)/;
const COPY = /снимок|сохран|копи|ЦБ|табли/i;

export const isLiveSource = (s) => { const t = String(s || ''); return LIVE.test(t) && !COPY.test(t); };

export function withMeta(q, { source = '', asOf = 0, now = Date.now() } = {}) {
  return Object.assign(q, { src: source, live: isLiveSource(source), asOf, fetched: now });
}

export const isFresh = (q, now = Date.now(), maxMs = 120000) => !!q && Number.isFinite(q.fetched) && now - q.fetched <= maxMs;

export function ageText(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'время неизвестно';
  const m = Math.round(ms / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return m + ' мин назад';
  const h = Math.round(m / 60);
  return h < 48 ? h + ' ч назад' : Math.round(h / 24) + ' дн. назад';
}

const money = (x) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x) + ' ₽';

// Итог сделки по валюте: цена, сумма, комиссия, итоговая сумма и текст для подтверждения.
export function describeTrade({ side, cur, qty, q, feeRate = 0, now = Date.now() }) {
  const price = side === 'buy' ? q.ask : q.bid, cost = r2(qty * price), fee = r2(cost * feeRate), total = side === 'buy' ? r2(cost + fee) : r2(cost - fee);
  const when = q.live ? 'получен ' + ageText(now - q.fetched) : q.asOf ? 'данные ' + ageText(now - q.asOf) : 'время данных неизвестно';
  const head = (side === 'buy' ? 'Купить ' : 'Продать ') + qty + ' ' + cur + ' по ' + price.toFixed(4).replace('.', ',') + ' ₽.';
  const sum = ` Сумма ${money(cost)}, комиссия ${money(fee)}, ${side === 'buy' ? 'спишется' : 'поступит'} ${money(total)}.`;
  const src = ` Источник курса: ${q.src || 'неизвестен'}, ${when}.`;
  const warn = q.live ? '' : '⚠ Курс не биржевой (копия, ЦБ или сохранённые данные), реальная цена может отличаться. ';
  return { price, cost, fee, total, text: warn + head + sum + src + ' Подтвердить сделку?' };
}
