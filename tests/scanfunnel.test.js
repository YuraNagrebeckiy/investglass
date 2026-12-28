import test from 'node:test';
import assert from 'node:assert/strict';
import { runCoreScan, lastFunnel } from '../src/engine/corescan.js';
import { classifyAnalysis, splitUniverse, reconcile, summarize, checksum, universeSummary, funnelHtml, FATES, FATE_TEXT, keyOf } from '../src/engine/scanfunnel.js';
import { passCrypto, isJunkCrypto } from '../src/engine/scanplan.js';

const NOW = 1.7e12, G = { ema: 'green', macd: 'green', rsi: 'green' };
const mk = (id, adx = 30) => ({
  core: 'core-1', market: 'crypto', id, hz: 'short', dir: 'short', verdict: 'SHORT', strength: 93, calcAt: NOW, quality: { status: 'ok' },
  spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } }, plan: { entry: 100, stop: 103, tp: 94, atr: 2, stopK: 1.5, tpK: 3, rrNet: 2.2, minRR: 1.5 },
  tfs: { '1h': { values: { volRatio: 1.2, rsi: 45, t: 1 }, lights: { short: { ...G } } }, '4h': { values: {}, lights: { short: { ...G } } }, '15m': { values: { rsi: 45 }, lights: { short: { ...G } } } },
  ext: { adx: { adx, pdi: 10, mdi: 25 }, struct: { ok: true, quality: 'pullback', reasons: [] }, levels: { supports: [], resistances: [] } },
});
const candles = Array.from({ length: 40 }, (_, i) => ({ t: i, o: 100, h: 101, l: 99, c: 100 }));
const gate = (an) => (an.id === 'B' ? { ok: false, reason: 'adx_flat', text: 'ADX ниже 20' } : { ok: true, score: 95 });
const young = { verdict: 'NO_TRADE', quality: { status: 'insufficient', reasons: ['1w: 120 свечей, нужно не меньше 35: истории мало, горизонт «Долгосрочный» для него не считается (актив торгуется недавно или данные не добрались)'] }, reasons: ['Данных недостаточно'] };
const AN = {
  A: () => mk('A'), B: () => mk('B', 15),
  C: () => ({ verdict: 'WAIT', quality: { status: 'ok' }, reasons: ['Short: нужны три зелёных индикатора'] }),
  E: () => young,
  F: () => ({ verdict: 'NO_TRADE', quality: { status: 'ok' }, reasons: ['объём 0.30 от среднего, ниже 0.5'] }),
  H: () => { throw new Error('сбой расчёта'); },
};
const analyze = (inp) => (AN[inp.id] ? { ...AN[inp.id](), id: inp.id } : { verdict: 'WAIT' });
const mkAsset = (id, market = 'crypto') => ({ id, name: id, market, fee: 0.001, load: async () => candles });
const assets = [...'ABCDEFH'].map((id) => mkAsset(id)).concat([mkAsset('Z', 'bond')]);
const load = (a, tf) => (a.id === 'D' ? Promise.reject(new Error('нет')) : a.load(tf));

test('воронка: у каждого актива одна запись с судьбой, контрольная сумма сходится', async () => {
  const out = await runCoreScan(assets, 'short', { load, analyze, gateFn: gate, now: NOW });
  const by = Object.fromEntries(out.funnel.map((e) => [e.id, e]));
  assert.equal(out.funnel.length, assets.length);
  assert.deepEqual(Object.fromEntries(Object.entries(by).map(([k, e]) => [k, e.fate + (e.reason ? ':' + e.reason : '')])), {
    A: 'passed', B: 'rejected:adx_flat', C: 'wait:need_green', D: 'no_data:no_candles', E: 'insufficient:young', F: 'no_trade:volume', H: 'no_data:error', Z: 'unsupported:bond',
  });
  assert.equal(checksum(assets.map(keyOf), out.funnel).ok, true);
  assert.deepEqual(lastFunnel.short.keys, assets.map(keyOf));
});

test('воронка не меняет прежний результат: те же results, rejected и счётчики, что у сканера без неё', async () => {
  const out = await runCoreScan(assets, 'short', { load, analyze, gateFn: gate, now: NOW });
  assert.deepEqual(out.results.map((r) => r.id), ['A']);
  assert.deepEqual(out.rejected.map((r) => [r.id, r.reason]), [['B', 'adx_flat']]);
  assert.equal(out.stats.done, 8); assert.equal(out.stats.noData, 3); assert.equal(out.stats.passed, 1); assert.equal(out.stats.rejected, 1);
  assert.deepEqual(Object.keys(out).sort(), ['funnel', 'rejected', 'results', 'stats']);
});

test('остановка просмотра: не просмотренные активы получают судьбу cancelled, а не исчезают', async () => {
  let n = 0;
  const out = await runCoreScan(assets, 'short', { load, analyze: (i) => { n++; return analyze(i); }, gateFn: gate, now: NOW, concurrency: 1, isCancelled: () => n >= 3 });
  assert.equal(out.funnel.length, assets.length);
  assert.ok(out.funnel.filter((e) => e.fate === 'cancelled').length >= 4);
  assert.equal(checksum(assets.map(keyOf), out.funnel).ok, true);
  assert.equal(lastFunnel.short.cancelled, true);
});

test('классификация вердиктов ядра: машиночитаемые причины', () => {
  assert.deepEqual(classifyAnalysis(young).codes, ['young']);
  const q = (r) => classifyAnalysis({ verdict: 'NO_TRADE', quality: { status: 'insufficient', reasons: [r] } });
  assert.equal(q('4h: 20 свечей, нужно не меньше 35').reason, 'few_bars');
  assert.equal(q('1d: недостаточно истории для EMA 200 (150 свечей)').reason, 'no_ema');
  assert.equal(q('нет свечей 4h (подтверждение)').reason, 'no_candles_tf');
  assert.equal(q('у основного или подтверждающего таймфрейма не все индикаторы посчитаны').reason, 'indicators');
  assert.equal(classifyAnalysis({ verdict: 'NO_TRADE', quality: { status: 'ok' }, reasons: ['прибыль к риску после комиссий 1.20 ниже 1.5'] }).reason, 'rr');
  assert.equal(classifyAnalysis({ verdict: 'NO_TRADE', quality: { status: 'ok' }, reasons: ['ATR недоступен'] }).reason, 'no_atr');
  assert.equal(classifyAnalysis({ verdict: 'NO_TRADE', quality: { status: 'ok' }, reasons: ['цель ниже нуля'] }).reason, 'plan');
  assert.equal(classifyAnalysis(null).fate, 'no_data');
  assert.equal(classifyAnalysis({ quality: { status: 'unsupported', reasons: ['Облигации'] } }).fate, 'unsupported');
});

test('список крипты: состав kept совпадает с прежним фильтром passCrypto, остальные учтены с причиной', () => {
  let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const rows = Array.from({ length: 300 }, (_, i) => ({ id: 'C' + i + '-USDT', name: 'C' + i, price: rnd() < 0.05 ? 0 : rnd() * 100, vol: Math.floor(rnd() * 5e6), chg24: rnd() < 0.05 ? -70 : (rnd() - 0.5) * 20 }));
  for (const min of [0, 1e5, 1e6, 2e6]) {
    const sp = splitUniverse(rows, min, passCrypto, isJunkCrypto);
    assert.deepEqual(sp.kept.map((x) => x.id), rows.filter((x) => passCrypto(x, min)).map((x) => x.id));
    assert.equal(sp.kept.length + sp.dropped.length, rows.length);
    assert.ok(sp.dropped.every((x) => (x.fate === 'junk') === isJunkCrypto(rows.find((r) => r.id === x.id))));
  }
});

test('сведение с итогом окна, контрольная сумма и учёт списка', () => {
  const e = [{ id: 'A', market: 'crypto', fate: 'passed' }, { id: 'B', market: 'crypto', fate: 'passed' }, { id: 'C', market: 'crypto', fate: 'wait', reason: 'need_green' }];
  const r = reconcile(e, [{ id: 'A', market: 'crypto' }]);
  assert.deepEqual(r.map((x) => x.fate), ['passed', 'post_filter', 'wait']);
  assert.equal(summarize(r).byFate.post_filter, 1);
  assert.equal(checksum(['crypto:A', 'crypto:B', 'crypto:C'], e).ok, true);
  const bad = checksum(['crypto:A', 'crypto:B', 'crypto:C', 'crypto:D'], [...e, e[0]]);
  assert.equal(bad.ok, false); assert.deepEqual(bad.missing, ['crypto:D']); assert.deepEqual(bad.duplicates, ['crypto:A']);
  const u = universeSummary({ source: 'OKX', raw: 700, usdt: 5, list: [1, 2, 3, 4].map((i) => ({ id: 'X' + i })), cutIds: ['Y'] }, { kept: [{}, {}, {}], dropped: [{ fate: 'junk' }] }, ['crypto:a', 'crypto:b', 'crypto:c']);
  assert.equal(u.okTotals, true); assert.equal(u.okScanned, true); assert.equal(u.junk, 1); assert.equal(u.cut, 1);
  assert.equal(universeSummary({ usdt: 9, list: [1, 2], cutIds: [] }, null, []).okTotals, false);
});

test('блок воронки: все судьбы имеют подпись, названия экранируются, несходимость заметна', () => {
  assert.ok(FATES.every((f) => FATE_TEXT[f]));
  const entries = [{ id: 'X', name: '<b>X</b>', market: 'crypto', fate: 'wait', reason: 'need_green' }, { id: 'Y', name: 'Y', market: 'crypto', fate: 'passed' }];
  const ok = funnelHtml({ title: 'краткосрок', entries, check: checksum(['crypto:X', 'crypto:Y'], entries), uni: null });
  assert.match(ok, /сходится/); assert.doesNotMatch(ok, /<b>X<\/b>/); assert.match(ok, /&lt;b&gt;X/);
  const bad = funnelHtml({ title: 'краткосрок', entries, check: checksum(['crypto:X', 'crypto:Y', 'crypto:Z'], entries), uni: null });
  assert.match(bad, /НЕ сходится/);
});
