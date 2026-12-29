import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldSend, planMoved, card, keyOf } from '../src/engine/ideas.js';

const H = 3600e3;
const idea = (price, tier = 'top', atr = 0.0004) => ({ key: 'stock:KUZB:short:long', tier, hz: 'long', score: 91, rating: 136.5, r: { market: 'stock', id: 'KUZB', name: 'КузнецкийБ', dir: 'short', price, stop: price * 1.05, tp: price * 0.87, rr: 2.13, atr, atrPct: 1.7, mainTf: '1d', fee: 0.003 } });
const sent = (price, at, tier = 'top') => ({ at, tier, hz: 'long', msgId: 1, stale: false, entry: price, atr: 0.0004 });
const withPlat = (v, fn) => { const old = globalThis.IG_PLATFORM; if (v === undefined) delete globalThis.IG_PLATFORM; else globalThis.IG_PLATFORM = v; try { return fn(); } finally { if (old === undefined) delete globalThis.IG_PLATFORM; else globalThis.IG_PLATFORM = old; } };

test('новая идея и устаревшая отправляются', () => {
  assert.equal(shouldSend(null, idea(0.02375), 0, 6), true);
  assert.equal(shouldSend({ ...sent(0.02375, 0), stale: true }, idea(0.02375), 1 * H, 6), true);
});

test('та же идея с тем же планом не повторяется и после паузы (случай KUZB)', () => {
  const prev = sent(0.02375, 0);
  for (let h = 1; h <= 30; h += 1) assert.equal(shouldSend(prev, idea(0.02375), h * H, 1), false, 'через ' + h + ' ч');
});

test('внутри паузы идея не повторяется, даже если вход сдвинулся', () => {
  assert.equal(shouldSend(sent(0.02375, 0), idea(0.0300), 2 * H, 6), false);
});

test('после паузы идея повторяется, если вход сдвинулся не меньше чем на 0,5 ATR', () => {
  const prev = sent(0.02375, 0);
  assert.equal(shouldSend(prev, idea(0.02375 + 0.00021), 7 * H, 6), true);
  assert.equal(shouldSend(prev, idea(0.02375 - 0.00021), 7 * H, 6), true);
  assert.equal(shouldSend(prev, idea(0.02375 + 0.00019), 7 * H, 6), false);
});

test('повышение с обычной идеи до топа отправляется сразу', () => {
  assert.equal(shouldSend(sent(0.02375, 0, 'good'), idea(0.02375, 'top'), 1 * H, 6), true);
});

test('старые записи без цены входа ведут себя как раньше: повтор после паузы', () => {
  const old = { at: 0, tier: 'top', hz: 'long', msgId: 1, stale: false };
  assert.equal(planMoved(old, idea(0.02375)), true);
  assert.equal(shouldSend(old, idea(0.02375), 7 * H, 6), true);
  assert.equal(shouldSend(old, idea(0.02375), 5 * H, 6), false);
});

test('ключ идеи прежний', () => {
  assert.equal(keyOf({ market: 'stock', id: 'KUZB', dir: 'short' }, 'long'), 'stock:KUZB:short:long');
});

test('метка платформы в заголовке карточки идеи только если задана', () => {
  const a = withPlat('PC', () => card(idea(0.02375), { place: 1, now: 0 }));
  assert.match(a.caption, /^🏆 ТОП #1 · КузнецкийБ \(#KUZB\) · Short · Акция · долгосрок · PC\n/);
  assert.match(a.text, /^🏆 ТОП #1 .* · PC\nОбновлено /);
  const b = withPlat(undefined, () => card(idea(0.02375), { place: 1, now: 0 }));
  assert.match(b.caption, /^🏆 ТОП #1 · КузнецкийБ \(#KUZB\) · Short · Акция · долгосрок\n/);
});
