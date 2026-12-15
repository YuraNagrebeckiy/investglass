// Построение 4-часовых свечей из часовых для Мосбиржи (источник 4h не отдаёт). Время свечей в секундах.
// Корзины по московскому времени: до 14:00, 14:00–18:00, с 18:00 до конца суток (вечерняя сессия). Это блоки торговой сессии, а не ровные 4 часа.
// Каждая свеча помечена derived и получает end: момент окончания корзины в секундах. Свеча считается закрытой только после него.
export const mskHour = (t) => Math.floor(((t + 10800) % 86400) / 3600);
export const mskDay = (t) => Math.floor((t + 10800) / 86400);
const END_H = [14, 18, 24];

export function resample4h(h1) {
  const out = [];
  let key = null, cur = null;
  for (const c of h1 || []) {
    const h = mskHour(c.t), b = h < 14 ? 0 : h < 18 ? 1 : 2, k = mskDay(c.t) * 3 + b;
    if (k !== key) {
      cur = { t: c.t, o: c.o, h: c.h, l: c.l, c: c.c, v: +c.v || 0, n: 1, derived: '1h', end: mskDay(c.t) * 86400 - 10800 + END_H[b] * 3600 };
      out.push(cur); key = k;
    } else { cur.h = Math.max(cur.h, c.h); cur.l = Math.min(cur.l, c.l); cur.c = c.c; cur.v += +c.v || 0; cur.n++; }
  }
  return out;
}
