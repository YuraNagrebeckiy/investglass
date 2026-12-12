import test from 'node:test';
import assert from 'node:assert/strict';
import { isLiveSource, withMeta, isFresh, ageText, describeTrade } from '../src/engine/quotes.js';
import { quote } from '../src/engine/fxops.js';

test('биржевой источник отличается от копий, снимков, ЦБ и сохранённых данных', () => {
  assert.equal(isLiveSource('USDRUBF'), true);
  assert.equal(isLiveSource('EURRUB_TOM, через прокси'), true);
  assert.equal(isLiveSource('USDRUBF, снимок от 11.12.2026, 10:00'), false);
  assert.equal(isLiveSource('официальный курс ЦБ РФ, только закрытие за 160 дн. (Мосбиржа не ответила)'), false);
  assert.equal(isLiveSource('последние данные, сохранённые на этом устройстве 10.12.2026 (USDRUBF)'), false);
  assert.equal(isLiveSource(''), false);
  assert.equal(isLiveSource(undefined), false);
});

test('курс свежий только в пределах двух минут', () => {
  const now = 1_000_000;
  const q = withMeta(quote(80, 0), { source: 'USDRUBF', asOf: now - 5000, now: now - 60000 });
  assert.equal(q.live, true); assert.equal(isFresh(q, now), true);
  assert.equal(isFresh(q, now + 61001), false);
  assert.equal(isFresh(null, now), false);
  assert.equal(isFresh({ fetched: NaN }, now), false);
});

test('возраст данных пишется словами', () => {
  assert.equal(ageText(20000), 'только что'); assert.equal(ageText(5 * 60000), '5 мин назад');
  assert.equal(ageText(3 * 3600000), '3 ч назад'); assert.equal(ageText(72 * 3600000), '3 дн. назад');
  assert.equal(ageText(NaN), 'время неизвестно');
});

test('описание покупки и продажи: сумма, комиссия, итог; для небиржевого курса есть предупреждение', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  const live = withMeta(quote(80, 0), { source: 'USDRUBF', asOf: now - 12 * 3600000, now: now - 120000 });
  const b = describeTrade({ side: 'buy', cur: 'USD', qty: 100, q: live, feeRate: 0.001, now });
  assert.equal(b.cost, 8000); assert.equal(b.fee, 8); assert.equal(b.total, 8008);
  assert.ok(!b.text.includes('⚠')); assert.ok(b.text.includes('USDRUBF')); assert.ok(b.text.includes('получен 2 мин назад'));
  const s = describeTrade({ side: 'sell', cur: 'USD', qty: 100, q: live, feeRate: 0.001, now });
  assert.equal(s.total, 7992);
  const cbr = withMeta(quote(80, 0), { source: 'официальный курс ЦБ РФ, только закрытие', asOf: 0, now });
  const c = describeTrade({ side: 'buy', cur: 'USD', qty: 1, q: cbr, feeRate: 0, now });
  assert.ok(c.text.startsWith('⚠')); assert.ok(c.text.includes('время данных неизвестно'));
});
