// Выгрузка облигаций кабинета для наблюдения на ПК (scripts/bond-watch.mjs в InvestGlass PC). Отдаются только выпуски и количество: остатки денег, налоги и журнал операций в файл не попадают.
// Формат совместим с состоянием кабинета: brokers[].bonds[secid] = { name, qty }, поэтому ПК читает файл как есть.
export const EXPORT_NAME = 'cabinet.json';

export function bondExport(state, now = Date.now()) {
  const brokers = [];
  for (const b of (state && Array.isArray(state.brokers) ? state.brokers : [])) {
    const bonds = {};
    for (const [secid, p] of Object.entries(b.bonds || {})) {
      const qty = Number(p && p.qty);
      if (qty > 0) bonds[secid] = { name: String((p && p.name) || secid), qty };
    }
    if (Object.keys(bonds).length) brokers.push({ key: String(b.key || ''), name: String(b.name || ''), bonds });
  }
  return { v: 1, kind: 'ig-bonds', exportedAt: new Date(now).toISOString(), brokers };
}

export const bondCount = (exp) => new Set(exp.brokers.flatMap((b) => Object.keys(b.bonds))).size;
export const exportText = (state, now) => JSON.stringify(bondExport(state, now), null, 2);
