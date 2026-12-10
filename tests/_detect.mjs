// Рабочая копия логики detect из src/candles.js без обращения к странице (оттуда нельзя импортировать в Node). При изменении правил в candles.js обновите и этот файл.
const body = (c) => Math.abs(c.c - c.o), rng = (c) => (c.h - c.l) || 1e-9, isUp = (c) => c.c > c.o, isDn = (c) => c.c < c.o;
const upS = (c) => c.h - Math.max(c.o, c.c), loS = (c) => Math.min(c.o, c.c) - c.l;
const avgR = (cs, i) => { const a = cs.slice(Math.max(0, i - 13), i + 1); return a.reduce((s, c) => s + rng(c), 0) / a.length; };
const trend = (cs, i, k = 6) => { if (i < k) return 0; const m = (cs[i - 1].c - cs[i - k].c) / avgR(cs, i); return m > 2 ? 1 : m < -2 ? -1 : 0; };
export function detect(cs, i) {
  const out = [], c = cs[i], p = cs[i - 1], q = cs[i - 2], ar = avgR(cs, i);
  const add = (name, bias, len) => out.push({ i, len, name, bias });
  const t1 = trend(cs, i);
  if (body(c) <= 0.1 * rng(c) && rng(c) > 0.3 * ar) add('Доджи', 'neutral', 1);
  const sm = body(c) >= 0.05 * rng(c);
  if (sm && loS(c) >= 2 * body(c) && upS(c) <= 0.35 * body(c) + 0.05 * rng(c) && rng(c) > 0.5 * ar) {
    if (t1 < 0) add('Молот', 'bull', 1);
    else if (t1 > 0) add('Повешенный', 'bear', 1);
  }
  if (sm && upS(c) >= 2 * body(c) && loS(c) <= 0.35 * body(c) + 0.05 * rng(c) && rng(c) > 0.5 * ar) {
    if (t1 > 0) add('Падающая звезда', 'bear', 1);
    else if (t1 < 0) add('Перевёрнутый молот', 'bull', 1);
  }
  if (body(c) >= 0.9 * rng(c) && rng(c) >= 1.2 * ar) add(isUp(c) ? 'Бычий марубозу' : 'Медвежий марубозу', isUp(c) ? 'bull' : 'bear', 1);
  if (p) {
    const tp = trend(cs, i - 1);
    if (c.h < p.h && c.l > p.l) add('Внутренний бар', 'neutral', 2);
    if (isDn(p) && isUp(c) && c.o <= p.c && c.c >= p.o && body(c) > body(p) && tp < 0) add('Бычье поглощение', 'bull', 2);
    if (isUp(p) && isDn(c) && c.o >= p.c && c.c <= p.o && body(c) > body(p) && tp > 0) add('Медвежье поглощение', 'bear', 2);
    const inside = body(p) >= 0.6 * rng(p) && Math.max(c.o, c.c) <= Math.max(p.o, p.c) && Math.min(c.o, c.c) >= Math.min(p.o, p.c) && body(c) < body(p) * 0.6;
    if (inside && isDn(p) && tp < 0) add('Бычье харами', 'bull', 2);
    if (inside && isUp(p) && tp > 0) add('Медвежье харами', 'bear', 2);
    if (isDn(p) && isUp(c) && body(p) >= 0.6 * rng(p) && c.o < p.c && c.c > (p.o + p.c) / 2 && c.c < p.o && tp < 0) add('Просвет в облаках', 'bull', 2);
    if (isUp(p) && isDn(c) && body(p) >= 0.6 * rng(p) && c.o > p.c && c.c < (p.o + p.c) / 2 && c.c > p.o && tp > 0) add('Завеса из тёмных облаков', 'bear', 2);
    if (Math.abs(c.l - p.l) <= 0.1 * ar && isDn(p) && isUp(c) && tp < 0) add('Пинцет по минимумам', 'bull', 2);
    if (Math.abs(c.h - p.h) <= 0.1 * ar && isUp(p) && isDn(c) && tp > 0) add('Пинцет по максимумам', 'bear', 2);
  }
  if (p && q) {
    const tq = trend(cs, i - 2);
    if (isDn(q) && body(q) >= 0.6 * rng(q) && body(p) <= 0.3 * body(q) && Math.max(p.o, p.c) <= q.c + 0.1 * ar && isUp(c) && c.c > (q.o + q.c) / 2 && tq < 0) add('Утренняя звезда', 'bull', 3);
    if (isUp(q) && body(q) >= 0.6 * rng(q) && body(p) <= 0.3 * body(q) && Math.min(p.o, p.c) >= q.c - 0.1 * ar && isDn(c) && c.c < (q.o + q.c) / 2 && tq > 0) add('Вечерняя звезда', 'bear', 3);
    const full = [q, p, c].every((x) => body(x) >= 0.5 * rng(x));
    if (full && [q, p, c].every(isUp) && p.c > q.c && c.c > p.c && p.o > q.o && p.o < q.c && c.o > p.o && c.o < p.c) add('Три белых солдата', 'bull', 3);
    if (full && [q, p, c].every(isDn) && p.c < q.c && c.c < p.c && p.o < q.o && p.o > q.c && c.o < p.o && c.o > p.c) add('Три чёрные вороны', 'bear', 3);
  }
  return out;
}
