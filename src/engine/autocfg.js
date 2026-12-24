// Настройки автоторговли: хранение, проверка и преобразование для движка (autoloop.js). Без интерфейса и сети, поэтому проверяется тестами.
// Разрешение на торговлю здесь не хранится: после перезагрузки страницы его нужно давать заново.
// Запас (reserve): доля выделенных денег в процентах (5–10), которая не идёт в сделки: комиссии, проскальзывание, фандинг, остаток от округления лота. По умолчанию 5 % для Мосбиржи и 10 % для крипты.
// Выбранный процент хранится отдельным ключом RESERVE_KEY (setReserve): экран настроек пересобирает объект настроек из полей и не знает про запас, поэтому getReserve берёт значение сначала оттуда, потом из настроек, потом по умолчанию.
export const KEY = 'ig_autotrade_cfg_v1';
export const RESERVE_KEY = 'ig_autotrade_reserve';
export const TITLE = { crypto: 'Крипта', moex: 'Мосбиржа' };
export const CURRENCY = { crypto: 'USDT', moex: 'RUB' };
export const MAX_LEV = 50;
export const RESERVE_OPTIONS = [5, 7, 10];
export const RESERVE_DEFAULT = { crypto: 10, moex: 5 };
export const RESERVE_HELP = 'Запас — часть выделенных денег, которая не идёт в сделки. Он покрывает комиссии, проскальзывание, фандинг и остаток от округления до лота. Чем больше запас, тем меньше сумма каждой сделки. 5 % подходит для Мосбиржи без плеча, 7 % для дорогих лотов или крипты без плеча, 10 % для крипты с плечом.';
const ACC = { on: false, budget: 0, min: 0, max: 0, risk: 1, maxOpen: 5, lev: 1, reserve: 5 };
export const CFG_DEFAULT = { crypto: { ...ACC, reserve: RESERVE_DEFAULT.crypto }, moex: { ...ACC, reserve: RESERVE_DEFAULT.moex }, allowLong: true, allowShort: true, strongOnly: false, minStrength: 0 };

const okRes = (v) => Number.isFinite(+v) && +v >= 5 && +v <= 10;
function readStored() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const o = JSON.parse(localStorage.getItem(RESERVE_KEY)), out = {};
    for (const c of ['crypto', 'moex']) if (o && okRes(o[c])) out[c] = +o[c];
    return out;
  } catch { return {}; }
}
let picked = readStored();
// Запас в процентах для рынка: выбранный на экране, иначе из настроек, иначе по умолчанию.
export function getReserve(cls, cfg) {
  if (okRes(picked[cls])) return +picked[cls];
  if (cfg && cfg[cls] && okRes(cfg[cls].reserve)) return +cfg[cls].reserve;
  return RESERVE_DEFAULT[cls];
}
export function setReserve(cls, pct) {
  if (!okRes(pct) || !(cls in RESERVE_DEFAULT)) return false;
  picked = { ...picked, [cls]: +pct };
  try { localStorage.setItem(RESERVE_KEY, JSON.stringify(picked)); } catch { /* нет хранилища или места: значение действует до перезагрузки */ }
  return true;
}

const merge = (o) => {
  const x = o && typeof o === 'object' ? o : {};
  return { ...CFG_DEFAULT, ...x, crypto: { ...CFG_DEFAULT.crypto, ...(x.crypto || {}) }, moex: { ...CFG_DEFAULT.moex, ...(x.moex || {}), lev: 1 } };
};
export function loadCfg(storage) { try { return merge(JSON.parse(storage.getItem(KEY))); } catch { return merge(null); } }
export function saveCfg(storage, cfg) { try { storage.setItem(KEY, JSON.stringify(cfg)); } catch { /* нет места */ } }

export function validateCfg(cfg) {
  const errors = [], active = ['crypto', 'moex'].filter((c) => cfg[c] && cfg[c].on);
  if (!active.length) errors.push('Включите хотя бы один счёт: крипта или Мосбиржа');
  if (!cfg.allowLong && !cfg.allowShort) errors.push('Выберите Long, Short или оба направления');
  if (!(cfg.minStrength >= 0 && cfg.minStrength <= 100)) errors.push('Минимальная сила сигнала от 0 до 100');
  for (const c of active) {
    const a = cfg[c], t = TITLE[c] + ': ';
    if (!(a.budget > 0)) errors.push(t + 'укажите выделенную сумму');
    if (!(a.min >= 0)) errors.push(t + 'минимальная сумма входа не может быть отрицательной');
    if (!(a.max >= 0)) errors.push(t + 'максимальная сумма входа не может быть отрицательной');
    if (a.max > 0 && a.min > a.max) errors.push(t + 'минимум входа больше максимума');
    if (a.budget > 0 && a.min > a.budget) errors.push(t + 'минимум входа больше выделенной суммы');
    if (!(a.risk > 0 && a.risk <= 5)) errors.push(t + 'риск на сделку должен быть от 0,01 до 5 %');
    if (a.reserve !== undefined && !(a.reserve >= 5 && a.reserve <= 10)) errors.push(t + 'запас денег должен быть от 5 до 10 %');
    if (!(Number.isInteger(a.maxOpen) && a.maxOpen >= 1 && a.maxOpen <= 50)) errors.push(t + 'число открытых позиций от 1 до 50');
    if (c === 'crypto' && !(Number.isInteger(a.lev) && a.lev >= 1 && a.lev <= MAX_LEV)) errors.push(t + `плечо должно быть целым числом от 1 до ${MAX_LEV}`);
  }
  return { ok: errors.length === 0, errors, active };
}

// max равен 0: ограничения сверху нет, размер определяется риском и свободными деньгами. Плечо только у крипты, у Мосбиржи всегда 1.
export const toEngineCfg = (cfg, cls, feeRate) => ({
  riskPct: cfg[cls].risk, minNotional: cfg[cls].min, maxNotional: cfg[cls].max, maxOpen: cfg[cls].maxOpen, feeRate, lev: cls === 'crypto' ? Math.max(1, cfg[cls].lev || 1) : 1,
  reservePct: getReserve(cls, cfg),
  allowLong: cfg.allowLong, allowShort: cfg.allowShort, strongOnly: cfg.strongOnly, minStrength: cfg.minStrength,
  // Не больше двух одновременных позиций в одну сторону на одном горизонте по крипте: связанные альты ходят вместе и закрываются по стопу одной свечой. У Мосбиржи 0 (без этого лимита).
  maxSameDir: cls === 'crypto' ? 2 : 0,
});

// Выделенная сумма: первый раз создаёт счёт, потом меняет бюджет и свободные деньги на разницу. Уменьшить ниже уже вложенного нельзя.
export async function applyBudget(store, amount, currency) {
  const acc = await store.getAccount();
  if (!acc) return store.initAccount(amount, { currency });
  if (amount === acc.budget) return acc;
  const cash = acc.cash + (amount - acc.budget);
  if (cash < 0) throw new Error('Нельзя уменьшить сумму ниже уже вложенной в открытые позиции');
  const upd = { ...acc, budget: amount, cash };
  await store.backend.batch([{ op: 'put', store: 'accounts', value: upd }]);
  return upd;
}
