// Новости для сообщений Telegram только из проверенных источников, в трёх группах: про актив, про отрасль, про связанные активы.
// Общие новости рынка под видом новостей актива не показываются: если подходящих заголовков нет, группа остаётся пустой. Чистые функции, без сети.
import { titleHas, aliasesFor, SYN } from './newsmatch.js';

export const TRUSTED = ['interfax.ru', 'rbc.ru', 'kommersant.ru', 'vedomosti.ru', 'moex.com', 'cbr.ru', 'cointelegraph.com', 'forklog.com', 'coindesk.com'];
export const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
export const isTrusted = (u) => { const h = hostOf(u); return !!h && TRUSTED.some((d) => h === d || h.endsWith('.' + d)); };

// Ключевые слова отрасли и её главных драйверов (по началу слова). Для отраслей без уверенных слов группа не искать.
export const SECTOR_KW = {
  'Нефть и газ': ['нефт', 'brent', 'опек', 'баррел', 'нефтян', 'газов', 'спг'],
  'Химия и удобрения': ['удобрен', 'калийн', 'аммиак', 'фосфат', 'карбамид', 'агрохим'],
  'Финансы': ['ключев', 'ставк', 'банк россии', 'цб ', 'банков', 'кредит'],
  'Металлургия и добыча': ['металлург', 'сталь', 'стали', 'коксующ', 'прокат', 'железная руда', 'алюмин', 'никел'],
  'Золотодобыча': ['золот'],
  'Электросети': ['электросет', 'тариф на передач', 'россети'],
  'Электрогенерация': ['электроэнерг', 'генерац', 'оптовый рынок электр'],
  'Телекоммуникации': ['сотов', 'телеком', 'связи ', 'мобильн'],
  'Недвижимость и строительство': ['ипотек', 'застройщ', 'новострой'],
  'Транспорт': ['авиакомпан', 'авиаперевоз', 'авиац'],
  'Потребительский сектор': ['розниц', 'потребительск', 'сети магазин'],
  'Интернет-компании': ['маркетплейс', 'электронная торгов', 'интернет-реклам'],
  'Криптовалюты': ['крипт', 'crypto', 'биткоин', 'биткойн', 'bitcoin', 'ethereum', 'etf'],
};
const sectorKey = (s) => Object.keys(SECTOR_KW).find((k) => String(s || '').startsWith(k)) || null;

const pick = (feed, aliases, seen, limit) => {
  const out = [];
  for (const it of feed) {
    if (out.length >= limit) break;
    if (!it || !it.t || seen.has(it.t) || !isTrusted(it.u)) continue;
    if (aliases.some((a) => titleHas(it.t, a))) { seen.add(it.t); out.push({ t: it.t, u: it.u, d: it.d || 0, host: hostOf(it.u) }); }
  }
  return out;
};

// asset: { id, name, market }, links: содержимое config/links.json, feed: лента [{ t, u, d, g }], opts: { maxAge: часы, full }
export function relatedNews(feed, asset, links, opts = {}) {
  const now = opts.now || Date.now(), maxAge = (opts.maxAge || 72) * 3600e3;
  const fresh = (feed || []).filter((x) => x && (!x.d || now - x.d * 1000 <= maxAge)).sort((a, b) => (b.d || 0) - (a.d || 0));
  const seen = new Set(), items = (links && links.items) || {}, id = String(asset.id || '').replace('-USDT', '').toUpperCase();
  const info = asset.market === 'crypto' ? { sector: 'Криптовалюты', factors: 'спрос на риск, потоки в ETF, регулирование', links: id === 'BTC' ? [] : ['BTC'] } : items[asset.id] || null;
  const own = pick(fresh, aliasesFor(asset, { full: opts.full }), seen, 4);
  const key = info && sectorKey(info.sector);
  const sector = key ? pick(fresh, SECTOR_KW[key], seen, 3) : [];
  const linkedIds = (info && info.links) || [], linked = [];
  for (const l of linkedIds) {
    const al = asset.market === 'crypto' ? aliasesFor({ id: l + '-USDT', market: 'crypto' }) : SYN[l] || (items[l] ? aliasesFor({ id: l, name: items[l].name, market: 'stock' }) : []);
    if (!al.length) continue;
    for (const n of pick(fresh, al, seen, 1)) linked.push({ ...n, about: l });
    if (linked.length >= 3) break;
  }
  return { own, sector, linked, sectorName: info ? info.sector : null, factors: info ? info.factors || (links.sectors && links.sectors[info.sector] && links.sectors[info.sector].factors) || null : null, linkedIds, known: !!info };
}
