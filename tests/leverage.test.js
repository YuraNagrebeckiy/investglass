import test from 'node:test';
import assert from 'node:assert/strict';
import { openWithLimits } from '../src/engine/autotrade.js';
import { advance, settle, newAccount, liqPrice, marginOf, equity } from '../src/engine/simulator.js';
import { slotSize, markPnl } from '../src/engine/autosize.js';
import { summarize } from '../src/engine/autoview.js';
import { validateCfg, loadCfg, toEngineCfg } from '../src/engine/autocfg.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
const dec = (dir = 'long') => ({ key: 'k' + dir, market: 'crypto', id: 'LINK-USDT', name: 'LINK', hz: 'mid', dir, signalT: 1000, plan: { atr: 2, stopK: 2, tpK: 3, tf: '1h' }, feeRate: 0.001 });
const candles = [{ t: 900, o: 100, h: 101, l: 99, c: 100 }, { t: 1100, o: 100, h: 101, l: 99.5, c: 100 }];
const pre = [{ t: 900, o: 100, h: 101, l: 99, c: 100 }, { t: 1100, o: 100, h: 101, l: 99.5, c: 100 }];
const open = (lev, dir = 'long', cash = 1000, maxOpen = 10) => openWithLimits(newAccount(cash), [], dec(dir), candles, { riskPct: 1, allowShort: true, sizing: 'slots', maxOpen, lev, minNotional: 0, maxNotional: 0 });

test('цена ликвидации: лонг ниже входа, шорт выше, при большем плече ближе', () => {
  const a = liqPrice({ dir: 'long', entry: 100, qty: 1, margin: 10, feeIn: 0.1, feeRate: 0.001 });
  near(a, 90.1 / 0.994);
  const b = liqPrice({ dir: 'short', entry: 100, qty: 1, margin: 10, feeIn: 0.1, feeRate: 0.001 });
  near(b, 109.9 / 1.006);
  assert.ok(liqPrice({ dir: 'long', entry: 100, qty: 1, margin: 5, feeIn: 0.1, feeRate: 0.001 }) > a);
});
test('открытие с плечом 5: залог = объём / 5, комиссия с объёма, счёт уменьшается на залог и комиссию', () => {
  const r = open(5), p = r.position;
  assert.equal(r.ok, true); assert.equal(p.lev, 5);
  near(p.margin, p.qty * p.entry / 5); near(p.feeIn, p.qty * p.entry * 0.001);
  near(r.account.cash, 1000 - p.margin - p.feeIn);
  near(p.margin + p.feeIn + p.slot * 0, p.margin + p.feeIn);
  assert.ok(p.margin <= 100.2 && p.margin > 90, `залог ${p.margin}`);
  assert.ok(p.liq < p.entry && p.liq > 0); assert.equal(p.fundingRate8h, 0.0001);
});
test('плечо 1 остаётся обычной сделкой без залога и ликвидации', () => {
  const p = open(1).position;
  assert.equal(p.lev, undefined); assert.equal(p.liq, undefined); assert.equal(marginOf(p), p.qty * p.entry);
});
test('ликвидация: теряется весь залог, на счёт ничего не возвращается, деньги сходятся', () => {
  const r = open(30), p = r.position;
  assert.ok(p.liq > p.stop);
  const c = [...pre, { t: 4700, o: p.liq + 0.3, h: p.liq + 0.4, l: p.liq - 1, c: p.liq - 0.5 }];
  const adv = advance(p, c);
  assert.equal(adv.closed, true); assert.equal(adv.position.exitReason, 'liquidation'); near(adv.position.exit, p.liq);
  near(adv.position.net, -p.margin - p.feeIn);
  const acct = settle(r.account, adv.position);
  near(acct.cash, 1000 - p.margin - p.feeIn + (p.margin + adv.position.net + p.feeIn)); near(acct.cash, 1000 - p.margin - p.feeIn);
  near(acct.realized, -p.margin - p.feeIn);
  const s = summarize(acct, [adv.position]); assert.equal(s.ok, true);
});
test('гэп через ликвидацию: выход по цене открытия, потеря не больше залога', () => {
  const r = open(30), p = r.position;
  const adv = advance(p, [...pre, { t: 4700, o: p.liq - 2, h: p.liq - 1, l: p.liq - 5, c: p.liq - 3 }]);
  assert.equal(adv.position.exitReason, 'liquidation_gap'); near(adv.position.net, -p.margin - p.feeIn);
});
test('стоп ближе ликвидации: закрывается по стопу, итог с комиссиями и плечом, залог возвращается', () => {
  const r = open(2), p = r.position;
  assert.ok(p.liq < p.stop);
  const adv = advance(p, [...pre, { t: 4700, o: 99, h: 99, l: p.stop - 0.1, c: p.stop }]);
  assert.equal(adv.position.exitReason, 'stop');
  const q = adv.position, gross = (q.exit - p.entry) * p.qty;
  near(q.net, gross - p.feeIn - q.feeOut);
  const acct = settle(r.account, q); near(acct.cash, 1000 + q.net);
  assert.equal(summarize(acct, [q]).ok, true);
});
test('высокое плечо: ликвидация раньше стопа, и стоп дальше ликвидации помечен', () => {
  const p = open(30).position;
  assert.equal(p.liqBeforeStop, true);
  const adv = advance(p, [...pre, { t: 4700, o: 99, h: 99, l: p.stop - 1, c: p.stop }]);
  assert.equal(adv.position.exitReason, 'liquidation');
});
test('фандинг: каждые 8 часов лонг платит, шорт получает; пересечение трёх границ', () => {
  const rl = open(5, 'long').position, rs = open(5, 'short').position;
  const t0 = 8 * 3600 * 10 + 100, cs = [{ t: t0, o: 100, h: 100.2, l: 99.9, c: 100 }, { t: t0 + 3600, o: 100, h: 100.2, l: 99.9, c: 100 }, { t: t0 + 8 * 3600 + 3600, o: 100, h: 100.2, l: 99.9, c: 100 }, { t: t0 + 16 * 3600 + 3600, o: 100, h: 100.2, l: 99.9, c: 100 }];
  const a = advance({ ...rl, lastT: t0, fillT: t0 - 1000, signalT: t0 - 4000 }, cs), b = advance({ ...rs, lastT: t0, fillT: t0 - 1000, signalT: t0 - 4000 }, cs);
  near(a.position.funding, 2 * 0.0001 * rl.qty * 100); near(b.position.funding, -2 * 0.0001 * rs.qty * 100);
  assert.ok(markPnl(a.position, 100).abs < markPnl({ ...a.position, funding: 0 }, 100).abs);
});
test('закрытие по тейку с плечом: итог и деньги на счёте сходятся с фандингом', () => {
  const r = open(5), p = { ...r.position, funding: 0.05 };
  const adv = advance(p, [...pre, { t: 4700, o: 101, h: p.tp + 1, l: 100.5, c: p.tp }]);
  assert.equal(adv.position.exitReason, 'tp');
  const q = adv.position; near(q.net, (q.exit - p.entry) * p.qty - p.feeIn - q.feeOut - 0.05);
  const acct = settle(r.account, q); near(acct.cash, 1000 + q.net); near(acct.fees, p.feeIn + q.feeOut + 0.05);
});
test('доля залога делится на места, мин и макс относятся к залогу, плечо увеличивает объём', () => {
  const a = slotSize({ cash: 1000, openCount: 0, maxOpen: 10, price: 50, lot: 0, feeRate: 0, lev: 5 });
  near(a.notional, 500); near(a.notional / 5, 100);
  const b = slotSize({ cash: 1000, openCount: 0, maxOpen: 10, max: 60, price: 50, lot: 0, feeRate: 0, lev: 5 });
  near(b.notional, 300);
  const c = slotSize({ cash: 1000, openCount: 0, maxOpen: 10, min: 150, price: 50, lot: 0, feeRate: 0, lev: 5 });
  near(c.notional, 750);
  const d = slotSize({ cash: 10, openCount: 0, maxOpen: 1, price: 50, lot: 0, feeRate: 0.001, lev: 10 });
  assert.ok(d.notional / 10 + d.notional * 0.001 <= 10 + 1e-9);
});
test('equity учитывает залог и результат; настройки: плечо только у крипты, 1..50', () => {
  const r = open(5), p = r.position;
  near(equity(r.account, [p], () => p.entry), 1000 - p.feeIn);
  const cfg = loadCfg({ getItem: () => JSON.stringify({ crypto: { on: true, budget: 100, lev: 5 }, moex: { on: true, budget: 1000, lev: 9 } }) });
  assert.equal(cfg.moex.lev, 1); assert.equal(validateCfg(cfg).ok, true);
  assert.equal(toEngineCfg(cfg, 'crypto', 0.001).lev, 5); assert.equal(toEngineCfg(cfg, 'moex', 0.001).lev, 1);
  cfg.crypto.lev = 51; assert.equal(validateCfg(cfg).ok, false); cfg.crypto.lev = 2.5; assert.equal(validateCfg(cfg).ok, false);
});
