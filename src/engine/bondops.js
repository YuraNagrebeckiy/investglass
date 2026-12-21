// Облигации на счёте брокера: покупка, зачисление купонов и погашений. Чистые функции над состоянием из ledger.js: каждая возвращает { state } или { error }.
// Покупка: чистая цена плюс накопленный купонный доход (НКД) плюс комиссия брокера и биржи, всё с рублёвого счёта брокера Мосбиржи.
// Купон зачисляется в день выплаты за вычетом НДФЛ (НКД, уплаченный при покупке, уменьшает налогооблагаемую часть первого купона).
// Купон положен тем лотам, которые куплены не позже чем за 2 дня до даты выплаты (приближение к дате фиксации реестра).
// Купонный доход (за вычетом НКД, уплаченного при покупке) записывается в поле gain операции: так он попадает в «реализованную прибыль» и итоги кабинета сходятся.
// Амортизация и погашение возвращают номинал: сначала возвращается стоимость покупки, превышение идёт в налоговую базу брокера, убыток при погашении её уменьшает.
import { settleYear, TAX } from './ledger.js';

const r2 = (x) => Math.round(x * 100) / 100;
const r8 = (x) => Math.round(x * 1e8) / 1e8;
const clone = (s) => JSON.parse(JSON.stringify(s));
export const LAG_MS = 2 * 86400e3;
const dateMs = (d) => Date.parse(d + 'T00:00:00Z');

export function bondCost(it, feeRate = 0) {
  const clean = r2(it.face * it.pricePct / 100 * it.qty), nkd = r2((it.accrued || 0) * it.qty), fee = r2((clean + nkd) * feeRate);
  return { clean, nkd, fee, total: r2(clean + nkd + fee) };
}

export function buyBonds(state, key, items, { feeRate = 0, ts = Date.now() } = {}) {
  if (!Array.isArray(items) || !items.length) return { error: 'Нет бумаг для покупки.' };
  for (const it of items) if (!it.secid || !Number.isInteger(it.qty) || it.qty < 1 || !(it.face > 0) || !(it.pricePct > 0)) return { error: 'Некорректные данные по бумаге ' + (it.name || it.secid || '') + '.' };
  const st = settleYear(state, key, ts); if (st.error) return st;
  const s = st.state, br = s.brokers.find((b) => b.key === key);
  if (br.kind === 'crypto') return { error: 'Облигации покупаются на счёте брокера Мосбиржи, а не брокера по крипте.' };
  const costs = items.map((it) => ({ it, c: bondCost(it, feeRate) })), total = r2(costs.reduce((a, x) => a + x.c.total, 0)), have = br.cash.RUB || 0;
  if (total > have + 1e-9) return { error: `Не хватает ${r2(total - have).toFixed(2)} ₽ на счёте «${br.name}»: нужно ${total.toFixed(2)}, есть ${have.toFixed(2)}.`, short: r2(total - have), need: total, have };
  br.cash.RUB = r2(have - total); br.bonds = br.bonds || {};
  for (const { it, c } of costs) {
    const pos = br.bonds[it.secid] || (br.bonds[it.secid] = { name: it.name || it.secid, face0: it.face, faceNow: it.face, qty: 0, basis: 0, nkd: 0, lots: [], paid: {} });
    pos.qty += it.qty; pos.basis = r2(pos.basis + c.clean + c.fee); pos.nkd = r2(pos.nkd + c.nkd); pos.lots.push({ qty: it.qty, ts });
    s.ops.unshift({ ts, type: 'bondbuy', cur: 'RUB', amount: -c.total, broker: br.name, asset: it.secid, pair: it.secid + '/RUB', side: 'buy', qty: it.qty, price: it.pricePct, fee: c.fee,
      note: `Куплено ${it.qty} шт. ${it.name || it.secid} по ${it.pricePct}% от номинала ${it.face} ₽, НКД ${c.nkd.toFixed(2)} ₽, комиссия ${c.fee.toFixed(2)} ₽` });
  }
  return { state: s, total };
}

// Сколько бумаг имеет право на выплату в эту дату.
export const payoutQty = (pos, date) => pos.lots.filter((l) => l.ts + LAG_MS <= dateMs(date)).reduce((a, l) => a + l.qty, 0);

export function bondPayout(state, key, secid, { date, kind, perUnit }, { taxRate = TAX.rate, ts = Date.now() } = {}) {
  if (!(perUnit > 0) || !date || (kind !== 'coupon' && kind !== 'amort')) return { error: 'Некорректная выплата.' };
  const s = clone(state), br = s.brokers.find((b) => b.key === key), pos = br && br.bonds && br.bonds[secid];
  if (!pos) return { error: 'Бумаги нет на счёте.', missing: true };
  const tag = kind + ':' + date;
  if (pos.paid[tag]) return { error: 'Эта выплата уже зачислена.', duplicate: true };
  if (kind === 'coupon') {
    const q = payoutQty(pos, date);
    if (!q) return { error: 'Бумага куплена после даты фиксации, купон не положен.', skipped: true };
    const gross = r2(perUnit * q), use = Math.min(pos.nkd, gross), tax = r2((gross - use) * taxRate), net = r2(gross - tax);
    pos.nkd = r2(pos.nkd - use); pos.paid[tag] = true;
    br.cash.RUB = r2(br.cash.RUB + net); br.taxPaidTotal = r2(br.taxPaidTotal + tax);
    s.ops.unshift({ ts, type: 'bondcoupon', cur: 'RUB', amount: gross, broker: br.name, asset: secid, pair: secid + '/RUB', side: 'sell', qty: q, price: perUnit, fee: 0, gain: r2(gross - use), note: `Купон ${pos.name}: ${q} шт. по ${perUnit.toFixed(2)} ₽ (${date})` });
    if (tax > 0) s.ops.unshift({ ts, type: 'tax', cur: 'RUB', amount: -tax, broker: br.name, note: `НДФЛ с купона ${pos.name} (${date}), НКД при покупке учтён ${use.toFixed(2)} ₽` });
    return { state: s, gross, tax, net, qty: q, name: pos.name };
  }
  const q = pos.qty, gross = r2(perUnit * q);
  pos.faceNow = r8(pos.faceNow - perUnit); pos.paid[tag] = true;
  let gain = 0;
  if (gross <= pos.basis) pos.basis = r2(pos.basis - gross); else { gain = r2(gross - pos.basis); pos.basis = 0; }
  const closed = pos.faceNow <= 1e-6;
  if (closed && pos.basis > 0) { gain = r2(gain - pos.basis); pos.basis = 0; }
  br.realizedYtd = r2(br.realizedYtd + gain); br.cash.RUB = r2(br.cash.RUB + gross);
  if (closed) delete br.bonds[secid];
  s.ops.unshift({ ts, type: 'bondamort', cur: 'RUB', amount: gross, broker: br.name, asset: secid, pair: secid + '/RUB', side: 'sell', qty: q, price: perUnit, fee: 0, gain,
    note: `${closed ? 'Погашение' : 'Амортизация'} ${pos.name}: ${q} шт. по ${perUnit.toFixed(2)} ₽ (${date}), результат для налога ${gain >= 0 ? '+' : '−'}${Math.abs(gain).toFixed(2)} ₽` });
  return { state: s, gross, gain, closed, qty: q, name: pos.name };
}

// Позиции: стоимость по последней цене (чистая цена в процентах от текущего номинала плюс НКД); без цены по стоимости покупки.
export function bondHoldings(state, px = {}) {
  const out = [];
  for (const b of state.brokers) for (const [secid, p] of Object.entries(b.bonds || {})) {
    const q = px[secid] && px[secid].price > 0 ? px[secid] : null;
    const value = q ? r2(p.qty * (p.faceNow * q.price / 100 + (q.accrued || 0))) : r2(p.basis + p.nkd);
    out.push({ broker: b.name, key: b.key, secid, name: p.name, qty: p.qty, faceNow: p.faceNow, avg: p.qty ? r2(p.basis / p.qty) : 0, price: q ? q.price : null, value, pnl: q ? r2(value - p.basis - p.nkd) : null });
  }
  return out;
}
export const bondValue = (state, px) => r2(bondHoldings(state, px).reduce((a, h) => a + h.value, 0));
