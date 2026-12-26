import test from 'node:test';
import assert from 'node:assert/strict';
import { histSummary, score, tier, pick, shouldSend, staleKeys, calc, card, keyOf, IDEA_DEFAULTS } from '../src/engine/ideas.js';
const mk = (o = {}) => ({ id: 'FET-USDT', name: 'FET', market: 'crypto', dir: 'short', price: 0.0804, atr: 0.0028, atrPct: 3.4, consensus: 0.86, volRatio: 1.3, rr: 2.1, stop: 0.0859, tp: 0.0693, fee: 0.001, mainTf: '4h', structure: { ok: true, quality: 'pullback', last: { type: 'BOS', dir: -1 }, support: 0.0859 }, detail: { '4h': { ema: 'green', macd: 'green', rsi: 'green', rsiValue: 41 } }, ...o });
const H = { n: 14, wins: 9, winRate: 9 / 14, avgR: 0.6, small: false };
test('оценка качества в пределах 0–100 и вклад блоков', () => {
  const a = score(mk(), H, 'confirm'); assert.ok(a.total > 0 && a.total <= 100); assert.equal(Math.round(Object.values(a.parts).reduce((x, y) => x + y, 0)), a.total);
  const best = score(mk({ consensus: 1, rr: 4, volRatio: 2 }), { n: 20, winRate: 1 }, 'confirm'); assert.equal(best.total, 100);
  assert.ok(score(mk(), H, 'none').total < score(mk(), H, 'confirm').total);
});
test('уровни: топ, хорошая, новости против исключают', () => {
  assert.equal(tier(mk(), H, 'neutral'), 'top');
  assert.equal(tier(mk(), H, 'against'), null);
  assert.equal(tier(mk({ rr: 1.7 }), H, 'none'), 'good');
  assert.equal(tier(mk(), { ...H, n: 5 }, 'none'), 'good');
  assert.equal(tier(mk({ volRatio: NaN }), H, 'none'), 'good');
  assert.equal(tier(mk({ structure: { ok: true, quality: 'trend' } }), H, 'none'), 'good');
  assert.equal(tier(mk(), { ...H, avgR: -0.1 }, 'none'), 'good');
});
test('отбор: топ идёт первым за счёт коэффициента, порог и лимит', () => {
  const items = [{ r: mk({ id: 'A' }), hz: 'mid', hist: { ...H, n: 5 }, news: 'confirm' }, { r: mk({ id: 'B' }), hz: 'mid', hist: H, news: 'none' }, { r: mk({ id: 'C', consensus: 0.3, rr: 1.5, volRatio: 0.6 }), hz: 'mid', hist: H, news: 'none' }];
  const p = pick(items, { ...IDEA_DEFAULTS, minScore: 50 });
  assert.equal(p[0].r.id, 'B'); assert.equal(p[0].tier, 'top'); assert.ok(p[0].rating > p[0].score);
  assert.ok(!p.some((x) => x.r.id === 'C'));
  assert.equal(pick(items, { ...IDEA_DEFAULTS, minScore: 50, topOnly: true }).length, 1);
  assert.equal(pick(items, { ...IDEA_DEFAULTS, minScore: 0, max: 1 }).length, 1);
  assert.equal(pick([{ r: mk(), hz: 'mid', hist: H, news: 'against' }], { ...IDEA_DEFAULTS, minScore: 0 }).length, 0);
});
test('повтор: пауза, повышение до топа, устаревшая идея', () => {
  const idea = { tier: 'good' }, now = 10 * 3600e3;
  assert.ok(shouldSend(null, idea, now, 6));
  assert.ok(!shouldSend({ at: now - 3600e3, tier: 'good' }, idea, now, 6));
  assert.ok(shouldSend({ at: now - 7 * 3600e3, tier: 'good' }, idea, now, 6));
  assert.ok(shouldSend({ at: now - 3600e3, tier: 'good' }, { tier: 'top' }, now, 6));
  assert.ok(!shouldSend({ at: now - 3600e3, tier: 'top' }, { tier: 'top' }, now, 6));
  assert.ok(shouldSend({ at: now - 60e3, tier: 'top', stale: true }, { tier: 'top' }, now, 6));
  const sent = { a: { hz: 'mid', at: now - 3600e3 }, b: { hz: 'mid', at: now - 3600e3 }, c: { hz: 'long', at: now - 3600e3 }, d: { hz: 'mid', at: now - 3600e3, stale: true }, e: { hz: 'mid', at: now - 100 * 3600e3 } };
  assert.deepEqual(staleKeys(sent, new Set(['a']), 'mid', now), ['b']);
});
test('расчёт на сумму: короткая и длинная позиции, комиссии', () => {
  const s = calc(mk(), [1000])[0], move = (0.0804 - 0.0693) / 0.0804;
  assert.ok(Math.abs(s.profit - (1000 * move - 2)) < 1e-6); assert.ok(Math.abs(s.loss - (1000 * (0.0859 - 0.0804) / 0.0804 + 2)) < 1e-6);
  const l = calc(mk({ dir: 'long', price: 100, stop: 98, tp: 104, fee: 0 }), [500])[0]; assert.ok(Math.abs(l.profit - 20) < 1e-9); assert.ok(Math.abs(l.loss - 10) < 1e-9);
  assert.equal(calc(mk({ market: 'stock' })).map((x) => x.amount).join(), '10000,50000,100000');
});
test('карточка: подпись до 1024 знаков, честные формулировки, ключ', () => {
  const idea = pick([{ r: mk(), hz: 'mid', hist: H, news: 'neutral' }], { ...IDEA_DEFAULTS, minScore: 0 })[0];
  const c = card(idea, { place: 1, news: ['+1 Заголовок (ссылка)'], now: Date.UTC(2026, 11, 16, 13, 0) });
  assert.ok(c.caption.length <= 1000 && c.text.length <= 3900);
  assert.match(c.caption, /^🏆 ТОП #1 · FET \(#FET\) · Short · Крипта · среднесрок/); assert.match(c.caption, /не вероятность/); assert.match(c.caption, /9 из 14 прибыльных \(64 %\)/);
  assert.match(c.text, /Торговый план/); assert.match(c.text, /1\s000 USDT/); assert.match(c.text, /отсутствие новостей|Новости \(оценка/);
  assert.equal(keyOf(mk(), 'mid'), 'crypto:FET-USDT:short:mid');
  assert.equal(histSummary(null).n, 0); assert.equal(histSummary({ n: 12, wins: 7, winRate: 7 / 12, avgR: 0.2 }).small, false);
  assert.match(card({ ...idea, hist: { n: 0 } }).text, /недостаточно/);
});
