// Справочные описания активов: отрасль, от чего зависит цена, новостные причины, что смотреть рядом.
// Это общая справка для понимания, а не инвестиционная рекомендация. Подробные карточки есть у крупнейших бумаг, остальные описываются по отрасли.
import { SECT } from './desc_sect.js';
import { SECT2, MAP, X } from './desc_sect2.js';
import { CAT, COINS, FULLC } from './desc_crypto.js';
import { METALS, FUND, FUND_DEF } from './desc_other.js';

const SECTORS = { ...SECT, ...SECT2 };

// Возвращает описание актива. ctx: { market: 'crypto' | 'stocks', kind: 'stock' | 'fund' | 'metal' }
export function describe(a, ctx) {
  const id = a.id, k = ctx.kind;
  if (ctx.market === 'crypto') {
    const sym = (a.name || id.replace('-USDT', '')).toUpperCase(), c = COINS[sym], cat = CAT[c ? c[1] : 'other'];
    return { kind: 'crypto', sector: cat.s, tagline: c ? c[2] : cat.t, summary: c ? cat.t : '', d: cat.d, n: cat.n, w: c ? c[3] : [['BTC', 'ориентир рынка'], ['ETH', 'вторая по размеру монета']], r: 'Риски: резкие колебания, круглосуточные торги, потеря привязки стейблкоина, взломы и решения регуляторов.', names: { name: c ? c[0] : FULLC[sym] || sym, code: sym, pair: id } };
  }
  if (k === 'metal' && METALS[id]) {
    const m = METALS[id];
    return { kind: 'metal', sector: m.s, tagline: m.t, summary: '', d: m.d, n: m.n, w: m.w, r: m.r, names: { name: a.name, full: a.full || '', code: id } };
  }
  if (k === 'fund' || k === 'metal') {
    const txt = `${a.name} ${a.full || ''} ${a.short || ''}`, hit = FUND.find(([re]) => re.test(txt)), f = hit ? hit[1] : FUND_DEF;
    return { kind: 'fund', sector: f.s, tagline: f.t, summary: a.low ? 'Паи торгуются редко, цена покупки и продажи может заметно различаться.' : '', d: f.d, n: f.n, w: f.w, r: f.r, names: { name: a.name, full: a.full || '', short: a.short || '', code: id, isin: a.isin || '' } };
  }
  const s = SECTORS[MAP[id] || 'other'];
  return { kind: 'stock', sector: s.s, tagline: X[id] || s.t, summary: X[id] ? s.t : '', d: s.d, n: s.n, w: s.w.filter(([t]) => t !== id), r: s.r, names: { name: a.name, full: a.full || '', code: id, isin: a.isin || '' } };
}
