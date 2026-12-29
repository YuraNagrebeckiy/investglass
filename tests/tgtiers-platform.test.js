import test from 'node:test';
import assert from 'node:assert/strict';
import { format, notBought } from '../src/engine/tgtiers.js';

const withPlat = (v, fn) => { const old = globalThis.IG_PLATFORM; if (v === undefined) delete globalThis.IG_PLATFORM; else globalThis.IG_PLATFORM = v; try { return fn(); } finally { if (old === undefined) delete globalThis.IG_PLATFORM; else globalThis.IG_PLATFORM = old; } };
const res = { market: 'stock', id: 'KUZB', hz: 'long', dir: 'short', plan: { entry: 0.02375, stop: 0.02497, tp: 0.0207, rrNet: 2.16 }, quote: { price: 0.02375, at: 0, fresh: true }, counts: { confirm: 7, neutral: 0, against: 0, na: 0 },
  score100: 91, scoreLabel: 'очень хороший', scorePenalties: [], negatives: [], missing: [], table: [{ state: 'confirm', name: 'EMA', reason: 'зелёный' }], core: { verdict: 'STRONG_SHORT' }, risks: ['риск'], positives: [] };
const top = { kind: 'enter', key: 'stock:KUZB:short:long', tier: 'TOP', from: null, at: 0, reason: '' };

test('TOP SIGNAL: метка в первой строке подписи и разбора', () => {
  const m = withPlat('PC', () => format(top, res, { name: 'КузнецкийБ', now: 0 }));
  assert.match(m.caption, /^🏆 TOP SIGNAL · PC\nКузнецкийБ \(#KUZB\) · SHORT · долгосрок\n/);
  assert.match(m.details, /^КузнецкийБ \(#KUZB\) · Акция · SHORT · долгосрок · PC\n/);
});

test('повышение и уровни: метка стоит после перехода', () => {
  const m = withPlat('Web', () => format({ ...top, kind: 'up', from: 'POTENTIAL' }, res, { name: 'КузнецкийБ', now: 0 }));
  assert.match(m.caption, /^🏆 TOP SIGNAL · ⬆ Повышен: POTENTIAL → TOP SIGNAL · Web\n/);
});

test('отмена, исключение и «не куплен»: метка в первой строке', () => {
  const c = withPlat('PC', () => format({ kind: 'cancel', key: 'stock:KUZB:short:long', from: 'TOP', reason: 'р', at: 0 }, null, { name: 'КузнецкийБ', prevDir: 'short' }));
  assert.match(c.caption, /^❌ СИГНАЛ ОТМЕНЁН · КузнецкийБ \(#KUZB\) · TOP SIGNAL SHORT · PC\nПричина: р\n/);
  const d = withPlat('PC', () => format({ kind: 'dropped', key: 'stock:KUZB:short:long', from: 'TOP', at: 0 }, null, { name: 'КузнецкийБ' }));
  assert.match(d.caption, /^⚪ АКТИВ ИСКЛЮЧЁН ИЗ НАБЛЮДЕНИЯ · КузнецкийБ \(#KUZB\) \(TOP SIGNAL → ОТКЛОНЁН\) · PC\n/);
  const n = withPlat('PC', () => notBought('КузнецкийБ', 'short', 'max_open', '', 0, 'KUZB'));
  assert.match(n, /^⚠ TOP SIGNAL НЕ КУПЛЕН · КузнецкийБ \(#KUZB\) SHORT · PC\nПричина: достигнут лимит открытых позиций\n/);
});

test('без метки тексты прежние', () => {
  const m = withPlat(undefined, () => format(top, res, { name: 'КузнецкийБ', now: 0 }));
  assert.match(m.caption, /^🏆 TOP SIGNAL\nКузнецкийБ/);
  assert.doesNotMatch(m.details.split('\n')[0], /PC|Web/);
  assert.doesNotMatch(withPlat(undefined, () => notBought('КузнецкийБ', 'short', 'max_open', '', 0, 'KUZB')).split('\n')[0], /PC|Web/);
});
