// Реестр правил инструментов (шаг объёма, шаг цены, минимальный ордер). Источники данных кладут сюда правила, расчёт позиции берёт их по рынку и коду актива.
const reg = new Map();
export function setSpecs(market, obj) { for (const [id, s] of Object.entries(obj || {})) if (s && typeof s === 'object') reg.set(market + ':' + id, s); }
export const getSpec = (market, id) => reg.get(market + ':' + id) || null;
export const clearSpecs = () => reg.clear();
