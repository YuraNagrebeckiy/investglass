// Правила слияния данных между устройствами для синхронизации через Google Таблицу. Чистые функции.
// Журнал и другие списки с id объединяются по записям; кабинет (учёт денег) объединяется только когда одна версия целиком содержит другую,
// иначе возвращается ok:false и пользователь выбирает версию сам. Тихой перезаписи нет.
const parse = (s) => { try { return JSON.parse(s); } catch { return undefined; } };
const isObjList = (a) => Array.isArray(a) && a.every((x) => x && typeof x === 'object' && 'id' in x);
const isPrimList = (a) => Array.isArray(a) && a.every((x) => x === null || typeof x !== 'object');
// Закрытая запись сильнее открытой, при равенстве сильнее та, где больше передвижений стопа и тейка.
const rank = (r) => (r && r.status === 'closed' ? 1e6 : 0) + ((r && Array.isArray(r.moves) && r.moves.length) || 0);
const LEDGER = new Set(['ig_cabinet', 'ig_cabinetbak']);
const opIds = (o) => (o && Array.isArray(o.ops) ? new Set(o.ops.map((x) => x && x.id)) : null);
const subset = (a, b) => { for (const x of a) if (!b.has(x)) return false; return true; };

export const isCritical = (k) => k === 'ig_cabinet' || k === 'ig_journal';

// local и server: строки значений ключа. Результат: { ok, value } или { ok: false }.
export function mergeKey(key, local, server) {
  if (local === server) return { ok: true, value: local };
  const a = parse(server), b = parse(local);
  if (a !== undefined && b !== undefined) {
    if (isObjList(a) && isObjList(b)) {
      const m = new Map(a.map((x) => [x.id, x]));
      for (const x of b) { const s = m.get(x.id); m.set(x.id, !s || rank(x) >= rank(s) ? x : s); }
      return { ok: true, value: JSON.stringify([...m.values()]) };
    }
    if (isPrimList(a) && isPrimList(b)) return { ok: true, value: JSON.stringify([...new Set([...a, ...b])]) };
    if (LEDGER.has(key)) {
      const sa = opIds(a), sb = opIds(b);
      if (sa && sb) {
        if (subset(sa, sb)) return { ok: true, value: local };
        if (subset(sb, sa)) return { ok: true, value: server };
      }
      return { ok: false };
    }
  } else if (LEDGER.has(key)) return { ok: false };
  return { ok: true, value: local };
}
