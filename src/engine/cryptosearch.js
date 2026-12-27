// Размер списка крипты и поиск по нему. Чистые функции без сети и браузера: общие для веб-версии и ПК-версии.
// Список приходит из topUsdt (по обороту за сутки), поэтому поиск идёт по всему списку, а не только по уже проанализированным монетам.
export const TOP_SIZES = [50, 100, 300, 600];
export const DEFAULT_TOP = 100;

export function normTop(v, sizes = TOP_SIZES, def = DEFAULT_TOP) {
  const n = Math.trunc(+v);
  return sizes.includes(n) ? n : def;
}

export function normQuery(q) {
  return String(q == null ? '' : q).trim().toUpperCase().replace(/[\s/_-]*USDT$/, '').replace(/[^0-9A-Z\u0400-\u04FF.]/g, '');
}

// Совпадение: 0 точный тикер, 1 тикер начинается с запроса, 2 запрос внутри тикера или названия. Иначе null.
function score(item, q) {
  const id = String(item.id || '').toUpperCase().replace(/-USDT$/, '');
  const name = String(item.name || '').toUpperCase();
  if (id === q || name === q) return 0;
  if (id.startsWith(q) || name.startsWith(q)) return 1;
  if (id.includes(q) || name.includes(q)) return 2;
  return null;
}

// Возвращает до limit монет; внутри одного уровня совпадения порядок как в исходном списке (чем выше оборот, тем выше).
export function searchCoins(list, query, limit = 30) {
  const q = normQuery(query);
  if (!q || !Array.isArray(list)) return [];
  const out = [];
  list.forEach((x, i) => {
    if (!x) return;
    const s = score(x, q);
    if (s !== null) out.push({ ...x, rank: i + 1, match: s });
  });
  out.sort((a, b) => a.match - b.match || a.rank - b.rank);
  return out.slice(0, Math.max(0, limit));
}
