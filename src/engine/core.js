// Единое ядро учёта кабинета. Все операции (рубли, валюта, акции и будущие активы) проводятся через commit():
// проверка отрицательных остатков, защита от повторного проведения, остатки до и после, дебет и кредит, итоги по комиссиям и налогам.
// Также здесь версия формата состояния, миграция, сохранение с резервной копией, восстановление после перезагрузки и расчёт общего портфеля.
import { taxOwed } from './ledger.js';
import { CURRENCIES, selfTaxTotal } from './fxops.js';
import { stockHoldings } from './stockops.js';

export const SCHEMA = 2;
export const KEYS = { main: 'ig_cabinet', bak: 'ig_cabinet_bak' };
const CAP_OPS = 2000, SEEN_CAP = 500, DUP_MS = 1500;
const r2 = (x) => Math.round(x * 100) / 100;
const r8 = (x) => Math.round(x * 1e8) / 1e8;

// Версия 1 (без номеров операций) переводится на версию 2. Итоги прошлых лет берутся из того, что есть в состоянии.
export function migrate(s) {
  if (!s || typeof s !== 'object' || !s.wallet || !Array.isArray(s.brokers) || !Array.isArray(s.ops)) return null;
  if (s.v === SCHEMA) return s;
  if (s.v !== 1) return null;
  const n = JSON.parse(JSON.stringify(s));
  n.v = SCHEMA; n.seq = n.ops.length; n.seen = []; n.last = null;
  n.ops.forEach((o, i) => { if (!o.id) o.id = 'legacy-' + (n.ops.length - i); });
  const selfBase = Object.values(n.selfTax || {}).reduce((a, x) => a + (x.base || 0), 0);
  n.totals = {
    fees: 0,
    taxes: r2(n.brokers.reduce((a, b) => a + (b.taxPaidTotal || 0), 0) + Object.values(n.selfTax || {}).reduce((a, x) => a + (x.paid || 0), 0)),
    realized: r2(n.brokers.reduce((a, b) => a + (b.realizedYtd || 0), 0) + selfBase),
  };
  return n;
}

// Остатки по всем счетам в одном списке: деньги по валютам, количество бумаг (ключ STK:тикер) и маржа открытых сделок (ключ POS:номер).
export function snapshot(s) {
  const o = {}, add = (k, v) => { if (v) o[k] = r8((o[k] || 0) + v); };
  add('RUB', s.wallet.RUB);
  for (const b of s.brokers) {
    for (const [c, v] of Object.entries(b.cash || {})) add(c, v);
    for (const [id, p] of Object.entries(b.stocks || {})) add('STK:' + id, p.qty);
    for (const [id, p] of Object.entries(b.positions || {})) add('POS:' + id, p.margin);
  }
  return o;
}

export function invariants(s) {
  const bad = [], eps = -1e-6;
  const chk = (v, what) => { if (!Number.isFinite(v)) bad.push(`${what}: некорректное число`); else if (v < eps) bad.push(`${what}: отрицательный остаток ${v}`); };
  chk(s.wallet.RUB, 'кошелёк, RUB');
  for (const b of s.brokers) {
    for (const [c, v] of Object.entries(b.cash || {})) chk(v, `${b.name}, ${c}`);
    for (const [id, p] of Object.entries(b.stocks || {})) chk(p.qty, `${b.name}, ${id}`);
    for (const [id, p] of Object.entries(b.positions || {})) chk(p.margin, `${b.name}, позиция ${p.symbol}`);
  }
  return bad;
}

const changed = (a, b) => {
  const before = {}, after = {}, debit = {}, credit = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k] || 0, y = b[k] || 0;
    if (Math.abs(x - y) < 1e-9) continue;
    before[k] = x; after[k] = y;
    if (y < x) debit[k] = r8(x - y); else credit[k] = r8(y - x);
  }
  return { before, after, debit, credit };
};

// Проведение операции. prev: состояние до операции, res: результат чистой функции модуля ({ state } или { error }).
export function commit(prev, res, meta = {}) {
  if (!res) return { error: 'Пустой результат операции.' };
  if (res.error) return res;
  const now = meta.now || Date.now(), p = migrate(prev), s = migrate(res.state);
  if (!p || !s) return { error: 'Состояние кабинета повреждено.' };
  const opId = meta.opId || `op-${now}-${p.seq + 1}`;
  if (p.seen.includes(opId)) return { error: 'Эта операция уже проведена.', duplicate: true };
  const added = s.ops.length - p.ops.length;
  const structural = added <= 0 && s.brokers.length > p.brokers.length;
  if (added <= 0 && !structural) return { error: 'Операция не оставила записи в журнале.' };
  const fresh = s.ops.slice(0, Math.max(0, added));
  const fp = JSON.stringify(fresh.map((o) => [o.type, o.amount, o.asset || '', o.qty || 0, o.broker || '']));
  if (fresh.length && p.last && p.last.fp === fp && now - p.last.t < DUP_MS) return { error: 'Такая же операция только что проведена.', duplicate: true };
  const bad = invariants(s);
  if (bad.length) return { error: 'Операция отклонена: ' + bad[0] + '.' };
  const diff = changed(snapshot(p), snapshot(s));
  fresh.forEach((o, i) => { o.id = i ? `${opId}.${i}` : opId; o.tx = opId; o.seq = p.seq + 1; o.bal = { before: diff.before, after: diff.after }; o.debit = diff.debit; o.credit = diff.credit; });
  const t = { ...(p.totals || { fees: 0, taxes: 0, realized: 0 }) };
  for (const o of fresh) {
    t.fees = r2(t.fees + (o.fee || 0)); t.realized = r2(t.realized + (o.gain || 0));
    if (o.type === 'tax' || o.type === 'selftax') t.taxes = r2(t.taxes - o.amount);
  }
  s.totals = t; s.seq = p.seq + 1; s.seen = [...p.seen.slice(-(SEEN_CAP - 1)), opId]; s.last = { fp, t: now };
  s.ops = s.ops.slice(0, CAP_OPS);
  return { ...res, state: s, op: structural ? null : s.ops[0] };
}

// Сохранение: перед записью прежняя версия уходит в резервную копию.
export function saveState(store, s) {
  try {
    const cur = store.getItem(KEYS.main);
    if (cur) store.setItem(KEYS.bak, cur);
    store.setItem(KEYS.main, JSON.stringify(s));
    return { ok: true };
  } catch (e) { return { ok: false, error: 'Не удалось сохранить кабинет: ' + e.message }; }
}

// Загрузка: основная запись, затем резервная, иначе новый счёт. Повреждённое состояние не принимается.
export function loadState(store, makeNew) {
  for (const key of [KEYS.main, KEYS.bak]) {
    try {
      const raw = store.getItem(key); if (!raw) continue;
      const s = migrate(JSON.parse(raw));
      if (s && !invariants(s).length) return { state: s, restored: key === KEYS.bak };
    } catch { /* пробуем следующую запись */ }
  }
  return { state: migrate(makeNew()), fresh: true };
}

// Общий портфель в рублях. Деньги в каждой валюте считаются один раз: рубли по курсу 1, валюта по цене продажи (bid), бумаги по последней цене.
// Если курса или цены нет, оценка идёт по цене покупки и в warnings появляется предупреждение.
export function portfolio(s, { quotes = {}, prices = {}, extra = 0, extraPnl = 0 } = {}) {
  const warnings = [], free = {};
  const add = (c, v) => { free[c] = r8((free[c] || 0) + v); };
  add('RUB', s.wallet.RUB);
  let fxPnl = 0;
  for (const b of s.brokers) {
    for (const [c, v] of Object.entries(b.cash || {})) if (c !== 'RUB') add(c, v);
    add('RUB', b.cash.RUB || 0);
  }
  const rows = [];
  for (const c of Object.keys(free)) {
    const amount = free[c];
    if (c === 'RUB') { rows.push({ ccy: c, amount, rate: 1, rub: r2(amount), live: true }); continue; }
    const lots = s.brokers.flatMap((b) => ((b.lots || {})[c] || [])), basis = lots.reduce((a, l) => a + l.qty * l.unit, 0), q = quotes[c];
    if (q && q.bid > 0) { rows.push({ ccy: c, amount, rate: q.bid, rub: r2(amount * q.bid), live: true, avg: amount ? basis / amount : null }); fxPnl += amount * q.bid - basis; }
    else { rows.push({ ccy: c, amount, rate: null, rub: r2(basis), live: false, avg: amount ? basis / amount : null }); warnings.push(`Нет актуального курса ${c}: стоимость взята по цене покупки.`); }
  }
  const stocks = stockHoldings(s, prices);
  for (const h of stocks) if (!h.price) warnings.push(`Нет актуальной цены ${h.id}: стоимость взята по цене покупки.`);
  const stocksRub = r2(stocks.reduce((a, h) => a + h.value, 0)), stockPnl = r2(stocks.reduce((a, h) => a + (h.pnl || 0), 0));
  const freeRub = r2(rows.reduce((a, r) => a + r.rub, 0)), invested = r2(stocksRub + extra), total = r2(freeRub + invested);
  const owedBroker = r2(s.brokers.reduce((a, b) => a + taxOwed(b), 0)), owedSelf = selfTaxTotal(s);
  const t = s.totals || { fees: 0, taxes: 0, realized: 0 }, unrealized = r2(fxPnl + stockPnl + extraPnl);
  const net = r2(total - s.external - owedBroker - owedSelf);
  return {
    total, freeRub, invested, stocksRub, rows, stocks, warnings, external: s.external,
    realized: t.realized, unrealized, fees: t.fees, taxesPaid: t.taxes, taxesOwed: r2(owedBroker + owedSelf), owedBroker, owedSelf,
    net, returnPct: s.external ? r2((net / s.external) * 100) : 0,
    drift: r2(total - s.external - (t.realized + unrealized - t.taxes)),
  };
}
export { CURRENCIES };
