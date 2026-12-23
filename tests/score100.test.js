import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSignal, scoreLabel } from '../src/engine/score100.js';
import { entryGate } from '../src/engine/entrygate.js';

const NOW = 1.7e12, G = { ema: 'green', macd: 'green', rsi: 'green' };
const mk = (o = {}) => ({
  core: 'core-1', market: 'crypto', id: 'X', hz: 'short', dir: 'short', verdict: 'SHORT', strength: 93, calcAt: NOW, quality: { status: 'ok' },
  spec: { roles: { primary: '1h', confirm: '4h', entry: '15m' } }, plan: { entry: 100, atr: 2, stopK: 1.5, tpK: 3, rrNet: 2.2, minRR: 1.5 },
  tfs: { '1h': { values: { volRatio: 1.2, rsi: 45, t: 1 }, lights: { short: { ...G } } }, '4h': { values: {}, lights: { short: { ...G } } }, '15m': { values: { rsi: 45 }, lights: { short: { ...G } } } },
  ext: { adx: { adx: 30, pdi: 10, mdi: 25 }, struct: { ok: true, quality: 'pullback', reasons: [] }, levels: { supports: [], resistances: [] } }, ...o,
});
const gate = (an, cfg = {}) => entryGate(an, 100, { now: NOW, ...cfg });

test('лучший сигнал без новостей даёт 95, с подтверждающими новостями 100', () => {
  assert.equal(scoreSignal(mk(), 100).score, 95);
  assert.equal(scoreSignal(mk(), 100, { news: { verdict: 'confirm' } }).score, 100);
  assert.equal(scoreLabel(95), 'очень хороший'); assert.equal(scoreLabel(75), 'хороший'); assert.equal(scoreLabel(60), 'наблюдение'); assert.equal(scoreLabel(59), 'отсев');
});

test('отказы: ADX ниже 20, ADX 25+ против, новости против, красный EMA или MACD на уточнении входа', () => {
  const a1 = mk(); a1.ext.adx = { adx: 18, pdi: 10, mdi: 25 };
  assert.equal(scoreSignal(a1, 100).refuse.reason, 'adx_flat');
  const a2 = mk(); a2.ext.adx = { adx: 30, pdi: 25, mdi: 10 };
  assert.equal(scoreSignal(a2, 100).refuse.reason, 'adx_against');
  assert.equal(scoreSignal(mk(), 100, { news: { verdict: 'against' } }).refuse.reason, 'news_against');
  const a3 = mk(); a3.tfs['15m'].lights.short.macd = 'red';
  assert.equal(scoreSignal(a3, 100).refuse.reason, 'entry_red');
  const a4 = mk(); a4.tfs['4h'].lights.short.macd = 'red';
  assert.equal(scoreSignal(a4, 100).refuse.reason, 'confirm_red');
});

test('минусы: RSI перегрет на уточнении входа (−2) и слабый объём 0,5–0,8× (−3); слабый RSI на уточнении отказ', () => {
  const a = mk(); a.tfs['15m'].lights.short.rsi = 'red'; a.tfs['15m'].values.rsi = 20;
  const s = scoreSignal(a, 100);
  assert.equal(s.refuse, null); assert.equal(s.penalties[0].points, -2); assert.equal(s.score, 95 - 2 - 2);
  const b = mk(); b.tfs['1h'].values.volRatio = 0.7;
  const sb = scoreSignal(b, 100);
  assert.equal(sb.parts.volume, 0); assert.equal(sb.score, 95 - 10 - 3);
  const w = mk(); w.tfs['15m'].lights.short.rsi = 'red'; w.tfs['15m'].values.rsi = 70;
  assert.equal(scoreSignal(w, 100).refuse.reason, 'entry_red');
});

test('вход: оценка ниже 75 даёт отказ low_score с перечнем недостающего, хороший сигнал проходит и несёт оценку', () => {
  const ok = gate(mk());
  assert.equal(ok.ok, true); assert.equal(ok.score, 95);
  const weak = mk(); weak.ext.adx = { adx: 22, pdi: 10, mdi: 25 }; weak.tfs['1h'].values.volRatio = 0.6; weak.plan.rrNet = 1.6; weak.ext.struct.quality = 'trend'; weak.tfs['4h'].lights.short.macd = 'yellow';
  const r = gate(weak);
  assert.equal(r.ok, false); assert.equal(r.reason, 'low_score'); assert.match(r.text, /Не хватает/);
});

test('вход: ADX ниже 20 отказ adx_flat; без an.ext шкала не применяется и старое правило красного на уточнении работает', () => {
  const a = mk(); a.ext.adx = { adx: 15, pdi: 10, mdi: 25 };
  assert.equal(gate(a).reason, 'adx_flat');
  const n = mk({ ext: null }); n.tfs['15m'].lights.short.rsi = 'red';
  assert.equal(gate(n).reason, 'entry_red');
  assert.equal(gate(mk({ ext: null })).ok, true);
  assert.equal(gate(mk(), { scoreGate: false }).ok, true);
});

test('вход: структура против и встречный уровень ближе 1,5 ATR остаются отказами', () => {
  const s = mk(); s.ext.struct = { ok: false, reasons: ['нет пробоя'] };
  assert.equal(gate(s).reason, 'structure');
  const l = mk(); l.ext.levels = { supports: [{ p: 98 }], resistances: [] };
  assert.equal(gate(l).reason, 'level');
});
