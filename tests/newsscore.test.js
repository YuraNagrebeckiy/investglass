import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSlots, dueSlot, nextSlot, allowance, chunk, parseReply, score, verdict, label, adjusted, buildMessages, DEFAULTS } from '../src/engine/newsscore.js';

const at = (iso) => Date.parse(iso);

test('слоты: разбор текста и сортировка', () => {
  assert.deepEqual(parseSlots('13:30:10, 9:05:4; плохо, 25:00'), [{ t: '09:05', n: 4 }, { t: '13:30', n: 10 }]);
  assert.equal(parseSlots('10:00')[0].n, 8);
});

test('слоты: какой слот наступил (время по Москве, UTC+3)', () => {
  const done = [];
  assert.equal(dueSlot(at('2026-12-16T05:00:00Z'), DEFAULTS.slots, done), null);
  const s = dueSlot(at('2026-12-16T11:40:00Z'), DEFAULTS.slots, done);
  assert.equal(s.t, '13:30'); assert.equal(s.key, '2026-12-16 13:30');
  assert.equal(dueSlot(at('2026-12-16T11:40:00Z'), DEFAULTS.slots, ['2026-12-16 13:30']), null);
  assert.equal(dueSlot(at('2026-12-16T20:00:00Z'), DEFAULTS.slots, []).t, '22:30');
  assert.equal(nextSlot(at('2026-12-16T11:40:00Z'), DEFAULTS.slots).t, '18:30');
  assert.equal(nextSlot(at('2026-12-16T20:00:00Z'), DEFAULTS.slots).tomorrow, true);
});

test('бюджет: резерв остаётся, ручное обновление берёт резерв', () => {
  assert.equal(allowance(10, 0, 50, 12), 10);
  assert.equal(allowance(10, 35, 50, 12), 3);
  assert.equal(allowance(10, 40, 50, 12), 0);
  assert.equal(allowance(10, 40, 50, 12, true), 10);
  assert.equal(allowance(10, 48, 50, 12, true), 2);
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

const batch = [{ k: 'crypto:BTC-USDT', name: 'BTC', market: 'crypto', h: [{ t: 'a' }, { t: 'b' }] }, { k: 'stock:SBER', name: 'Сбер', market: 'stock', h: [{ t: 'c' }] }];

test('ответ модели: JSON в обёртке, ограничение значений, мусор отбрасывается', () => {
  const txt = 'Вот ответ:\n```json\n{"assets":[{"k":"crypto:BTC-USDT","items":[{"i":0,"s":5,"rel":"asset","w":"приток в ETF"},{"i":1,"s":-1,"rel":"что-то"},{"i":7,"s":1}]},{"k":"нет","items":[]}]}\n```';
  const m = parseReply(txt, batch);
  assert.equal(m.size, 1);
  const rows = m.get('crypto:BTC-USDT');
  assert.equal(rows.length, 2); assert.equal(rows[0].s, 2); assert.equal(rows[1].rel, 'asset');
  assert.equal(parseReply('не json', batch), null);
  assert.equal(parseReply('{"x":1}', batch), null);
});

test('оценка: прямые заголовки весят больше, старые затухают, мало заголовков снижает уверенность', () => {
  const now = at('2026-12-16T12:00:00Z') / 1000 * 1000, d = now / 1000;
  const one = score([{ s: 2, rel: 'asset', d }], now, 'mid');
  assert.ok(one.score > 0.4 && one.score < 0.6);
  const many = score([{ s: 2, rel: 'asset', d }, { s: 2, rel: 'asset', d }, { s: 2, rel: 'asset', d }], now, 'mid');
  assert.ok(many.score > one.score);
  const old = score([{ s: -2, rel: 'asset', d: d - 3 * 86400 }, { s: 2, rel: 'asset', d }], now, 'short');
  assert.ok(old.score > 0.2);
  const macro = score([{ s: -2, rel: 'macro', d }, { s: 2, rel: 'asset', d }], now, 'mid');
  assert.ok(macro.score > 0);
  assert.equal(score([], now), null);
});

test('индикатор для входа: направление, подтверждение и «против»', () => {
  assert.equal(verdict('long', 0.5), 'confirm'); assert.equal(verdict('long', -0.5), 'against');
  assert.equal(verdict('short', -0.5), 'confirm'); assert.equal(verdict('short', 0.5), 'against');
  assert.equal(verdict('long', 0.1), 'neutral'); assert.equal(verdict('long', null), 'none');
  assert.equal(label(0.3), 'pos'); assert.equal(label(-0.3), 'neg'); assert.equal(label(0), 'neu');
  assert.equal(adjusted(72, 'long', 0.4), 78); assert.equal(adjusted(72, 'short', 0.4), 66); assert.equal(adjusted(72, 'long', null), 72);
  assert.equal(adjusted(98, 'long', 1), 100);
});

test('запрос к модели содержит только заголовки и номера', () => {
  const m = buildMessages([{ k: 'k1', name: 'N', market: 'stock', h: [{ t: 'Заголовок', d: 1 }] }], 3600e3 * 5);
  assert.equal(m[0].role, 'system');
  const data = JSON.parse(m[1].content);
  assert.equal(data[0].h[0].i, 0); assert.equal(data[0].h[0].t, 'Заголовок');
});
