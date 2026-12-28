// План просмотра «Общего анализа»: стиль отбора (пороги оборота), эшелоны акций, валютные пары БКС и ход просмотра по классам.
// Чистые функции без сети и браузера: общие для веб-версии и ПК-версии. Хранилище передаётся снаружи (любой объект вида localStorage).
export const STYLES = {
  conservative: { label: 'Консервативный', note: 'как раньше: только ликвидное', vol: { crypto: 2e6, stock: 5e6, fund: 2e6 } },
  balanced: { label: 'Сбалансированный', note: 'шире список, умеренная ликвидность', vol: { crypto: 1e6, stock: 2.5e6, fund: 1e6 } },
  aggressive: { label: 'Агрессивный', note: 'максимум активов, оборот от малого', vol: { crypto: 1e5, stock: 0, fund: 5e5 } },
};
export const DEFAULT_STYLE = 'conservative';
export const STYLE_KEY = 'ig_scan_style', LEVELS_KEY = 'ig_stock_lv';
export const LEVELS_ALL = [1, 2, 3], DEFAULT_LEVELS = [1, 2];

export const normStyle = (s) => (Object.prototype.hasOwnProperty.call(STYLES, s) ? s : DEFAULT_STYLE);
export const volMin = (style, cls) => STYLES[normStyle(style)].vol[cls] || 0;
// Мусорная крипта: цена не положительная или монета упала за сутки на 60% и больше (обвал, делистинг, дефолт проекта).
export const JUNK_DROP24 = -60;
export const isJunkCrypto = (x) => !x || (x.price !== undefined && !(x.price > 0)) || (Number.isFinite(x.chg24) && x.chg24 <= JUNK_DROP24);
// Крипта: оборот обязателен и мусорные монеты отсеиваются. Акции и фонды: если оборот не пришёл с биржи, актив остаётся (как и раньше).
export const passCrypto = (x, min) => !isJunkCrypto(x) && x.vol >= min;
export const passLiquid = (x, min) => !(x.vol > 0) || x.vol >= min;

export function normLevels(v) {
  const a = (Array.isArray(v) ? v : []).map(Number).filter((n) => LEVELS_ALL.includes(n));
  return a.length ? [...new Set(a)].sort((x, y) => x - y) : DEFAULT_LEVELS.slice();
}
export function readStyle(st) { try { return normStyle(st.getItem(STYLE_KEY)); } catch { return DEFAULT_STYLE; } }
export function readLevels(st) { try { return normLevels(JSON.parse(st.getItem(LEVELS_KEY))); } catch { return DEFAULT_LEVELS.slice(); } }
export function saveStyle(st, s) { const v = normStyle(s); try { st.setItem(STYLE_KEY, v); } catch { /* нет места */ } return v; }
export function saveLevels(st, lv) { const v = normLevels(lv); try { st.setItem(LEVELS_KEY, JSON.stringify(v)); } catch { /* нет места */ } return v; }

// Валютные пары к рублю, доступные в приложении БКС (раздел «Валюта и металлы», 9 валют).
export const FX_BCS = [
  { code: 'CNY', name: 'Китайский юань' }, { code: 'USD', name: 'Доллар США' }, { code: 'AED', name: 'Дирхам ОАЭ' },
  { code: 'EUR', name: 'Евро' }, { code: 'KZT', name: 'Казахстанский тенге' }, { code: 'KGS', name: 'Киргизский сом' },
  { code: 'AMD', name: 'Армянский драм' }, { code: 'BYN', name: 'Белорусский рубль' }, { code: 'TRY', name: 'Турецкая лира' },
];

export const CLASS_ORDER = ['crypto', 'stock', 'fund', 'metal', 'fx', 'index'];
export const CLASS_TITLE = { crypto: 'Крипта', stock: 'Акции', fund: 'Фонды', metal: 'Металлы', fx: 'Валюты', index: 'Индексы' };
export const STEPS = ['EMA, MACD, RSI на основном таймфрейме', 'подтверждение старшего таймфрейма', 'ADX', 'объём', 'структура рынка', 'уровни', 'прибыль к риску после комиссий', 'оценка 0–100'];

export const labelOf = (a) => (a.market === 'stock' && a.level ? `${a.name} (${a.level} эшелон)` : a.name);

export function classCounts(assets) {
  const out = {};
  for (const a of assets || []) out[a.market] = (out[a.market] || 0) + 1;
  return out;
}

// Ход просмотра: note(current) запоминает актив, который сейчас обрабатывается; groups() даёт список по классам. reset() перед каждым горизонтом.
export function makeFeed(assets) {
  const list = assets || [], by = new Map();
  for (const a of list) for (const k of new Set([a.name, a.id])) { if (!by.has(k)) by.set(k, []); by.get(k).push(a); }
  let seen = [], keys = new Set();
  const key = (a) => a.market + ':' + a.id;
  return {
    reset() { seen = []; keys = new Set(); },
    note(current) {
      const arr = by.get(current);
      if (!arr) return false;
      const a = arr.find((x) => !keys.has(key(x)));
      if (!a) return false;
      keys.add(key(a)); seen.push(a);
      return true;
    },
    groups() {
      const total = classCounts(list);
      return CLASS_ORDER.filter((c) => total[c]).map((c) => ({ cls: c, title: CLASS_TITLE[c], total: total[c], done: seen.filter((a) => a.market === c).length, items: seen.filter((a) => a.market === c).map(labelOf) }));
    },
  };
}
