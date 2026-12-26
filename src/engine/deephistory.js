// Подгрузка более ранних свечей для проверки стопа и тейка после долгого отсутствия.
// Биржа отдаёт за один запрос ограниченное окно (для сопровождения берутся последние 300 свечей), поэтому при долгом отсутствии момент срабатывания мог остаться за его краем.
// Здесь окно расширяется назад до момента входа (position.openedAt, секунды) постраничными запросами, не более maxPages страниц. Ранняя часть история не меняется, поэтому она кэшируется на время работы страницы.
// Сейчас умеет крипту (OKX); для остальных рынков возвращается то, что дал основной загрузчик. fetchOlder(position, beforeT) возвращает свечи старше beforeT (по возрастанию времени).
const cache = new Map();

async function defaultOlder() {
  if (typeof window === 'undefined') return null;
  try {
    const okx = await import('../data/okxdeep.js');
    return (p, t) => (p.market === 'crypto' ? okx.olderCandles(p.symbol || String(p.id).split(':')[1], p.tf, t) : []);
  } catch { return null; }
}

export async function deepenTrack(p, cs, fetchOlder = null, { maxPages = 30 } = {}) {
  const since = +p.openedAt;
  if (!(since > 0) || !Array.isArray(cs) || !cs.length || cs[0].t <= since) return cs;
  const fetcher = fetchOlder || (await defaultOlder());
  if (!fetcher) return cs;
  const key = `${p.id}|${p.tf}`;
  let head = cache.get(key);
  if (!head) {
    head = [];
    let complete = true;
    for (let i = 0; i < maxPages; i++) {
      const edge = head.length ? head[0].t : cs[0].t;
      if (edge <= since) break;
      let rows;
      try { rows = await fetcher(p, edge); } catch { complete = false; break; }
      const part = (rows || []).filter((c) => c.t < edge);
      if (!part.length) break;
      head = part.concat(head);
    }
    if (complete) cache.set(key, head);
  }
  const first = cs[0].t;
  const older = head.filter((c) => c.t < first);
  return older.length ? older.concat(cs) : cs;
}

export const clearDeepCache = () => cache.clear();
