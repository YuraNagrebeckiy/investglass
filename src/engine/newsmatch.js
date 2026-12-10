// Подбор новостей по бумаге из общей ленты заголовков (РБК, Коммерсантъ, Интерфакс, Cointelegraph, ForkLog, CoinDesk).
// Лента общая, а не по эмитентам: ищем названия и тикеры в заголовках. Чистые функции без обращения к странице.
const LEGAL = new Set(['пао', 'ао', 'оао', 'зао', 'ооо', 'нк', 'мкпао', 'группа', 'холдинг', 'компания', 'корпорация', 'ап', 'ао-п', 'ао-ап', 'акции', 'акция', 'обыкновенные', 'привилегированные', 'пр', 'гк', 'международная']);
const GENERIC = new Set(['банк', 'нефть', 'газ', 'металл', 'россия', 'российские', 'мобильные', 'телесистемы', 'русский', 'российский', 'энерго', 'торговый', 'финансовая']);

export const SYN = {
  SBER: ['сбербанк', 'сбер'], SBERP: ['сбербанк', 'сбер'], GAZP: ['газпром'], LKOH: ['лукойл'], ROSN: ['роснефть'], YDEX: ['яндекс'], VTBR: ['втб'], MGNT: ['магнит'],
  NVTK: ['новатэк'], GMKN: ['норникель', 'норильский никель'], PLZL: ['полюс'], CHMF: ['северсталь'], NLMK: ['нлмк'], MAGN: ['ммк', 'магнитогорск'], TATN: ['татнефть'],
  SNGS: ['сургутнефтегаз'], SNGSP: ['сургутнефтегаз'], MTSS: ['мтс'], AFLT: ['аэрофлот'], MOEX: ['мосбирж', 'московская биржа'], T: ['т-технологии', 'тинькофф'], TCSG: ['т-технологии', 'тинькофф'],
  OZON: ['озон', 'ozon'], PIKK: ['пик '], ALRS: ['алроса'], IRAO: ['интер рао'], HYDR: ['русгидро'], FEES: ['россети'], X5: ['x5', 'х5'], FIVE: ['x5', 'х5'], RUAL: ['русал'], PHOR: ['фосагро'],
};
export const COIN = {
  BTC: ['биткоин', 'биткойн', 'bitcoin'], ETH: ['эфир', 'ethereum'], SOL: ['solana', 'солана'], XRP: ['xrp', 'ripple'], DOGE: ['dogecoin', 'догикоин'], TON: ['toncoin', 'ton '], TRX: ['tron', 'трон'], ADA: ['cardano'], BNB: ['bnb', 'binance'],
};
const METAL = { GLDRUB_TOM: ['золот'], SLVRUB_TOM: ['серебр'], PLTRUB_TOM: ['платин'], PLDRUB_TOM: ['палладий'] };
const FXA = { USD: ['доллар'], EUR: ['евро'], CNY: ['юан'] };
const MACRO = ['ключев', 'банк россии', 'цб ', 'рубл', 'нефт', 'санкц', 'мосбирж', 'инфляц', 'индекс мосбиржи', 'курс'];

const tokens = (s) => String(s || '').toLowerCase().replace(/[«»"'().,]/g, ' ').split(/\s+/).filter((t) => t.length >= 4 && !LEGAL.has(t) && !GENERIC.has(t));

// r: { id, name, market }; extra: { full, coinName } — необязательные полные названия.
export function aliasesFor(r, extra = {}) {
  const id = String(r.id || ''), out = new Set();
  if (r.market === 'crypto') {
    const sym = id.replace('-USDT', '').toUpperCase();
    (COIN[sym] || []).forEach((x) => out.add(x));
    if (extra.coinName) tokens(extra.coinName).forEach((x) => out.add(x));
    if (sym.length >= 3) out.add(sym.toLowerCase());
  } else if (r.market === 'metal' && METAL[id]) METAL[id].forEach((x) => out.add(x));
  else if (r.market === 'fx') (FXA[id.slice(0, 3)] || []).forEach((x) => out.add(x));
  else {
    (SYN[id] || []).forEach((x) => out.add(x));
    if (!SYN[id]) tokens(r.name).concat(tokens(extra.full)).slice(0, 3).forEach((x) => out.add(x));
  }
  return [...out].filter(Boolean);
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function titleHas(title, alias) {
  const a = alias.toLowerCase(), end = a.trim().length <= 3 ? '(?![\\p{L}\\p{N}])' : '';
  return new RegExp('(^|[^\\p{L}\\p{N}])' + esc(a) + end, 'iu').test(title);
}

export function matchNews(items, aliases, limit = 6) {
  const seen = new Set(), res = [];
  for (const it of items || []) {
    if (!it || !it.t || !/^https?:\/\//.test(it.u || '') || seen.has(it.t)) continue;
    if (aliases.some((a) => titleHas(it.t, a))) { seen.add(it.t); res.push(it); }
  }
  return res.sort((a, b) => (b.d || 0) - (a.d || 0)).slice(0, limit);
}

// Общие новости рынка, когда по бумаге ничего не нашлось: для крипты лента крипторынка, для остального макро-заголовки.
export function generalNews(items, market, limit = 5) {
  const ok = (it) => it && it.t && /^https?:\/\//.test(it.u || '');
  const list = (items || []).filter(ok);
  const pick = market === 'crypto' ? list.filter((it) => it.g === 'crypto') : list.filter((it) => it.g !== 'crypto' && MACRO.some((m) => it.t.toLowerCase().includes(m)));
  return pick.sort((a, b) => (b.d || 0) - (a.d || 0)).slice(0, limit);
}
