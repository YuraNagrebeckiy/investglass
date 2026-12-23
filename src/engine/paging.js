// Постраничная загрузка: ISS Мосбиржи отдаёт не больше 500 строк за запрос. getPage(смещение) возвращает строки страницы ({ t, ... }), повторы по времени отбрасываются, итог по возрастанию времени.
export async function pageAll(getPage, { pageSize = 500, maxPages = 8, pause = null } = {}) {
  const out = [], seen = new Set();
  for (let i = 0; i < maxPages; i++) {
    const rows = await getPage(out.length);
    if (!rows || !rows.length) break;
    const fresh = rows.filter((r) => !seen.has(r.t));
    fresh.forEach((r) => seen.add(r.t)); out.push(...fresh);
    if (rows.length < pageSize || !fresh.length) break;
    if (pause) await pause();
  }
  return out.sort((a, b) => a.t - b.t);
}
