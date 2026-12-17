import test from 'node:test';
import assert from 'node:assert/strict';
import { adx, adxLast } from '../src/engine/adx.js';
import { classify, WEIGHTS, NO_PROB } from '../src/engine/tiers.js';

const NOW = Date.UTC(2026, 11, 17, 9, 0);
const L = (e, m, r) => ({ ema: e, macd: m, rsi: r });
const mkAn = ({ dir = 'long', P = L('green', 'green', 'green'), C = L('green', 'green', 'green'), verdict = 'STRONG_LONG', vol = 1.3, rrNet = 1.9, quality = 'ok' } = {}) => ({
  core: 'core-1', market: 'crypto', id: 'X-USDT', hz: 'mid', calcAt: NOW, verdict, dir, strength: 85, quality: { status: quality, reasons: [] }, signature: 's',
  spec: { roles: { primary: '4h', confirm: '1d', entry: '1h' }, ema: [20, 50, 200], stopK: 2, tpK: 4, minRR: 1.5 }, scores: { long: 0.9, short: -0.9 },
  tfs: { '4h': { role: 'primary', values: { price: 100, atr: 2, volRatio: vol, rsi: 58, macdHist: 1 }, lights: { long: P, short: L('red', 'red', 'red') } }, '1d': { role: 'confirm', values: {}, lights: { long: C, short: L('red', 'red', 'red') } } },
  plan: { dir, entry: 100, stop: 96, tp: 108, atr: 2, stopK: 2, tpK: 4, rrNet, minRR: 1.5 }, reasons: ['r'],
});
const good = { now: NOW, price: 100, quoteAt: NOW - 60e3, adx: { adx: 31, pdi: 30, mdi: 12 }, struct: { ok: true, reasons: [], last: { type: 'BOS', dir: 1 }, quality: 'pullback' }, levels: { supports: [{ p: 95, n: 3 }], resistances: [{ p: 112, n: 2 }] }, news: { verdict: 'neutral', items: [] }, gate: { ok: true } };

test('веса из ТЗ дают 100', () => { assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100); });

test('ADX: сильный рост даёт высокий ADX и +DI выше −DI, боковик низкий', () => {
  const up = Array.from({ length: 80 }, (_, i) => ({ h: 100 + i * 2 + 1, l: 100 + i * 2 - 1, c: 100 + i * 2 }));
  const r = adxLast(up); assert.ok(r.adx > 40 && r.pdi > r.mdi);
  const flat = Array.from({ length: 80 }, (_, i) => ({ h: 101 + (i % 2), l: 99 - (i % 2), c: 100 + (i % 2 ? 0.5 : -0.5) }));
  assert.ok(adxLast(flat).adx < 20);
  assert.equal(adxLast(up.slice(0, 20)), null);
  const a = adx(up.map((x) => x.h), up.map((x) => x.l), up.map((x) => x.c)); assert.ok(a.adx.every((v) => Number.isNaN(v) || (v >= 0 && v <= 100)));
});

test('TOP: все проверки пройдены, тот же вердикт ядра и правила входа', () => {
  const r = classify(mkAn(), good);
  assert.equal(r.tier, 'TOP'); assert.equal(r.missing.length, 0); assert.equal(r.status, 'TOP SIGNAL. ГОТОВ К РАССМОТРЕНИЮ ВХОДА.');
  assert.equal(r.table.length, 7); assert.equal(r.counts.confirm, 7); assert.equal(r.techScore, 100);
  assert.equal(r.probability.text, NO_PROB); assert.equal(r.probability.calibrated, false);
  assert.ok(r.fingerprint.startsWith('TOP|long|100|'));
});

test('TOP невозможен без вердикта ядра или без правил входа: максимум POTENTIAL, причина в списке недостающего', () => {
  const a = classify(mkAn({ verdict: 'WAIT' }), good);
  assert.equal(a.tier, 'POTENTIAL'); assert.ok(a.missing.some((m) => /Ядро автоторговли/.test(m)));
  const b = classify(mkAn(), { ...good, gate: { ok: false, text: 'Цена ушла от сигнала на 0.9 ATR' } });
  assert.equal(b.tier, 'POTENTIAL'); assert.ok(b.missing.some((m) => /ушла от сигнала/.test(m)));
  const c = classify(mkAn(), { ...good, gate: null }); assert.equal(c.tier, 'POTENTIAL');
});

test('POTENTIAL: объём ниже порога топа и нет подтверждения структурой; объясняет, чего не хватает', () => {
  const r = classify(mkAn({ vol: 0.8 }), { ...good, struct: { ok: true, reasons: [], last: null } });
  assert.equal(r.tier, 'POTENTIAL'); assert.ok(r.missing.some((m) => /Объём подтверждает/.test(m)) && r.missing.some((m) => /Структура цены/.test(m)));
});

test('новости против: уровень не выше WATCH; свежесть котировки обязательна для POTENTIAL', () => {
  assert.equal(classify(mkAn(), { ...good, news: { verdict: 'against', items: [] } }).tier, 'WATCH');
  const st = classify(mkAn(), { ...good, quoteAt: NOW - 3 * 3600e3 });
  assert.equal(st.tier, 'WATCH'); assert.equal(st.quote.fresh, false); assert.match(st.quote.note, /не считать текущей/);
  assert.equal(classify(mkAn(), { ...good, price: null, quoteAt: null }).quote.price, null);
});

test('WATCH: неполное подтверждение, перечислено что подтверждает, что нейтрально и чего ждём', () => {
  const r = classify(mkAn({ P: L('green', 'yellow', 'yellow'), C: L('yellow', 'yellow', 'yellow'), verdict: 'WAIT', vol: 1.1 }), { ...good, adx: { adx: 15, pdi: 20, mdi: 18 }, struct: { ok: true, reasons: [], last: null }, gate: null });
  assert.equal(r.tier, 'WATCH'); assert.match(r.why, /Подтверждают: .*Объём/); assert.ok(r.missing.length > 0); assert.equal(r.status, 'НАБЛЮДЕНИЕ. СДЕЛКУ НЕ ОТКРЫВАТЬ.');
});

test('ОТКЛОНЁН: слабая оценка, недостаток данных ядра, нет направления', () => {
  const weak = classify(mkAn({ P: L('red', 'red', 'red'), C: L('red', 'red', 'red'), verdict: 'WAIT', vol: 0.3 }), { ...good, adx: { adx: 30, pdi: 10, mdi: 30 }, struct: { ok: true, reasons: ['x'], last: { type: 'BOS', dir: -1 } }, levels: { supports: [], resistances: [{ p: 101, n: 3 }] } });
  assert.equal(weak.tier, 'REJECTED');
  const ins = classify({ ...mkAn(), quality: { status: 'insufficient' } }, good); assert.equal(ins.tier, 'REJECTED');
  assert.equal(classify({ ...mkAn(), dir: null, scores: {}, plan: null }, good).tier, 'REJECTED');
  assert.equal(classify(null).tier, 'REJECTED');
});

test('Short зеркален: ADX против, сопротивление вплотную даёт против', () => {
  const an = mkAn({ dir: 'short', verdict: 'SHORT' }); an.tfs['4h'].lights.short = L('green', 'green', 'green'); an.tfs['1d'].lights.short = L('green', 'green', 'green');
  const r = classify(an, { ...good, adx: { adx: 30, pdi: 30, mdi: 10 }, levels: { supports: [{ p: 99, n: 2 }], resistances: [] } });
  assert.equal(r.table.find((x) => x.id === 'adx').state, 'against'); assert.equal(r.table.find((x) => x.id === 'levels').state, 'against');
  assert.notEqual(r.tier, 'TOP');
});

test('отпечаток не меняется при тех же данных и меняется при смене уровня', () => {
  const a = classify(mkAn(), good).fingerprint, b = classify(mkAn(), { ...good, now: NOW + 60e3 }).fingerprint;
  assert.equal(a, b);
  assert.notEqual(a, classify(mkAn({ vol: 0.8 }), good).fingerprint);
});

test('данные недоступны не считаются нейтральными: покрытие и оценка по доступным', () => {
  const r = classify(mkAn({ vol: NaN }), { ...good, adx: null, struct: null, levels: null });
  assert.equal(r.counts.na, 4); assert.equal(r.coverage, 40); assert.notEqual(r.tier, 'TOP'); assert.notEqual(r.tier, 'POTENTIAL');
});
