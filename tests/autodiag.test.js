import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRecord, lightsText, summaryOf, csvOf, pushPass, reportOf, reasonRu } from '../src/engine/autodiag.js';

const c = { market: 'crypto', id: 'ARB-USDT', name: 'ARB', hz: 'short' };
const an = { verdict: 'WAIT', dir: 'short', strength: 71, quality: { status: 'ok', reasons: [] }, reasons: ['Short: нужны три зелёных индикатора на 1h', 'на 1h: EMA green, MACD yellow, RSI red'], calcAt: 1000,
  spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } }, plan: { entry: 0.1, stop: 0.11, tp: 0.09, atr: 0.001, rrNet: 1.58 },
  tfs: { '1h': { lights: { short: { ema: 'green', macd: 'yellow', rsi: 'red' } }, values: { volRatio: 0.9 } }, '4h': { lights: { short: { ema: 'green', macd: 'green', rsi: 'yellow' } } } } };

test('отказ из проверки входа записывается с кодом, текстом и цветами индикаторов', () => {
  const rec = makeRecord({ c, cls: 'crypto', an, price: 0.1, gate: { ok: false, reason: 'no_signal', text: 'Вердикт WAIT: условий входа нет' }, now: 5 });
  assert.equal(rec.decision, 'отказ'); assert.equal(rec.reason, 'no_signal'); assert.equal(rec.strength, 71);
  assert.equal(rec.lights.primary, 'EMA зелёный, MACD жёлтый, RSI красный'); assert.equal(rec.lights.entry, 'нет данных'); assert.equal(rec.rrNet, 1.58); assert.equal(rec.atrPct, 1);
});

test('вход возможен, отказ по лимитам суммы, уже в сделке и служебные причины', () => {
  const ok = makeRecord({ c, cls: 'crypto', an, price: 0.1, gate: { ok: true, chaseAtr: 0.1234 }, size: { ok: true }, now: 1 });
  assert.equal(ok.decision, 'вход возможен'); assert.equal(ok.chaseAtr, 0.12);
  const lim = makeRecord({ c, cls: 'crypto', an, price: 0.1, gate: { ok: true }, size: { ok: false, reason: 'cash_below_min', text: 'мало денег' }, now: 1 });
  assert.equal(lim.reason, 'cash_below_min'); assert.equal(lim.text, 'мало денег');
  assert.equal(makeRecord({ c, cls: 'crypto', an, price: 0.1, gate: { ok: true }, openPos: true, now: 1 }).decision, 'в сделке');
  const n = makeRecord({ c, cls: 'crypto', note: { reason: 'max_open' }, now: 1 });
  assert.equal(n.text, reasonRu('max_open')); assert.equal(n.decision, 'отказ');
});

test('сводка по решениям и причинам', () => {
  const recs = [{ decision: 'вход возможен' }, { decision: 'в сделке' }, { decision: 'отказ', reason: 'weak' }, { decision: 'отказ', reason: 'weak' }, { decision: 'отказ', reason: 'no_signal' }];
  assert.deepEqual(summaryOf(recs), { total: 5, enter: 1, open: 1, reject: 3, byReason: { weak: 2, no_signal: 1 } });
});

test('CSV: заголовок, кавычки экранируются, BOM для Excel', () => {
  const rec = makeRecord({ c: { ...c, name: 'A"B' }, cls: 'crypto', an, price: 0.1, gate: { ok: false, reason: 'weak', text: 'слабый; сигнал' }, now: Date.UTC(2026, 11, 22, 15, 0, 0) });
  const csv = csvOf([{ at: Date.UTC(2026, 11, 22, 15, 0, 0), recs: [rec] }]);
  assert.ok(csv.startsWith('\ufeff"Проход";"Актив"')); const lines = csv.split('\r\n'); assert.equal(lines.length, 2);
  assert.match(lines[1], /^"2026-12-22 15:00:00";"A""B";"crypto";"short";"WAIT";"71";"отказ";"weak";"слабый; сигнал"/);
});

test('хранится не больше заданного числа проходов, отчёт без секретов по построению', () => {
  let p = [];
  for (let i = 0; i < 12; i++) p = pushPass(p, { at: i, recs: [] });
  assert.equal(p.length, 8); assert.equal(p[0].at, 4);
  const rep = reportOf({ now: 0, passes: p, telegram: { last: 'x' } });
  assert.equal(rep.kind, 'investglass-autotrade-diag'); assert.deepEqual(rep.telegram, { last: 'x' }); assert.equal(rep.passes.length, 8);
  assert.equal(lightsText(null), 'нет данных');
});
