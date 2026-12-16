import test from 'node:test';
import assert from 'node:assert/strict';
import { fromJournal, fromAuto, analyze, holdText } from '../src/engine/tradereview.js';

const T0 = Date.parse('2026-12-15T10:00:00Z'), H = 3600;
const bars = (rows) => rows.map(([i, o, h, l, c]) => ({ t: T0 / 1000 + i * H, o, h, l, c }));
const jr = (x = {}) => ({ id: 1, ts: '2026-12-15T10:00:00Z', symbol: 'AAA-USDT', market: 'crypto', dir: 'long', price: 100, stop: 95, tp: 110, qty: 10, status: 'open', lights: { macd: 'green', ema: 'green', rsi: 'yellow', overall: 'Long' }, ...x });

test('журнал: причина входа и время', () => {
  const r = fromJournal(jr());
  assert.equal(r.status, 'open'); assert.equal(r.entryTs, T0);
  assert.match(r.entryWhy, /MACD зелёный/); assert.match(r.entryWhy, /RSI жёлтый/);
  assert.match(fromJournal(jr({ lights: null })).entryWhy, /не сохранена/);
});

test('журнал: закрытие по стопу и ручное', () => {
  const s = fromJournal(jr({ status: 'closed', exit: 95, exitTs: '2026-12-15T14:00:00Z', outcome: { kind: 'stop' } }), { net: -50, gross: -50, fees: 1, cur: 'USDT' });
  assert.equal(s.exitKind, 'stop'); assert.equal(s.exitTs, Date.parse('2026-12-15T14:00:00Z')); assert.match(s.exitWhy, /Сработал стоп/);
  const m = fromJournal(jr({ status: 'closed', exit: 98, exitTs: '2026-12-15T12:00:00Z', exitNote: 'сомнения' }));
  assert.equal(m.exitKind, 'manual'); assert.match(m.exitWhy, /сомнения/);
});

test('автоторговля: позиция и решение', () => {
  const p = { id: 'crypto:MON-USDT:day', symbol: 'MON-USDT', name: 'MON', market: 'crypto', dir: 'short', entry: 0.008, stop: 0.0083, tp: 0.0075, qty: 1000, openedAt: T0 / 1000, status: 'closed', exit: 0.0083, exitT: T0 / 1000 + 7200, exitReason: 'stop_gap', net: -1, gross: -0.3, feeIn: 0.1, feeOut: 0.1, pnlR: -1.4, riskAmount: 1 };
  const r = fromAuto(p, { verdict: 'Short', strength: 71, hz: 'day', price: 0.008 }, 'crypto');
  assert.equal(r.src, 'auto'); assert.equal(r.exitKind, 'stop'); assert.equal(r.gap, true); assert.equal(r.exitTs, T0 + 7200e3);
  assert.match(r.entryWhy, /сила сигнала 71/); assert.match(r.exitWhy, /гэпом/);
  const a = analyze(r, bars([[0, 0.008, 0.0081, 0.0079, 0.008], [1, 0.008, 0.0084, 0.008, 0.0083]]), T0 + 9e6);
  assert.ok(a.findings.some((f) => f.kind === 'bad' && /больше запланированного/.test(f.text)));
});

test('разбор: стоп после хода в плюс на 1R и больше', () => {
  const rec = fromJournal(jr({ status: 'closed', exit: 95, exitTs: '2026-12-15T16:00:00Z', outcome: { kind: 'stop' }, pnlR: -1 }), { net: -50, gross: -50, fees: 1, cur: 'USDT' });
  const a = analyze(rec, bars([[0, 100, 106, 99, 105], [1, 105, 107, 100, 101], [2, 101, 102, 94, 95], [3, 95, 96, 94, 95]]), T0 + 9e6);
  assert.ok(a.path.mfeR >= 1); assert.ok(a.findings.some((f) => f.kind === 'warn' && /Перед стопом/.test(f.text)));
  assert.equal(a.current.price, 95);
});

test('разбор: ручной выход с убытком, потом тейк', () => {
  const rec = fromJournal(jr({ status: 'closed', exit: 97, exitTs: '2026-12-15T12:00:00Z' }), { net: -30, gross: -30, fees: 1, cur: 'USDT' });
  const a = analyze(rec, bars([[0, 100, 101, 96, 97], [1, 97, 99, 96, 98], [3, 98, 111, 98, 110]]), T0 + 9e6);
  assert.ok(a.findings.some((f) => f.kind === 'bad' && /преждевременным/.test(f.text)));
  assert.ok(a.current.afterExitPct > 0);
});

test('разбор: открытая позиция, цена прошла стоп; соотношение 1 к 1', () => {
  const rec = fromJournal(jr({ stop: 95, tp: 105 }));
  const a = analyze(rec, bars([[0, 100, 101, 94, 96], [1, 96, 98, 95.5, 97]]), T0 + 5 * 3600e3);
  assert.ok(a.findings.some((f) => /достигала стопа/.test(f.text)));
  assert.ok(a.findings.some((f) => /ниже 1 к 1,5/.test(f.text)));
  assert.ok(a.current.toTpPct > 0 && a.current.floatR < 0);
});

test('разбор: стоп двигали против позиции; нет свечей', () => {
  const a = analyze(fromJournal(jr({ moves: [{ kind: 'stop', violation: true }] })), [], T0);
  assert.ok(a.findings.some((f) => f.kind === 'bad' && /нарушение плана/.test(f.text)));
  assert.equal(a.current, null);
  assert.equal(holdText(T0, T0 + 26 * 3600e3), '1 д 2 ч');
  assert.equal(holdText(T0, T0 + 90 * 6e4), '1 ч 30 мин');
});
