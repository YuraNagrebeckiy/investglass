import test from 'node:test';
import assert from 'node:assert/strict';
import { computePe, fundChecks, divStats } from '../src/engine/fund.js';
import { parseFeed, findAlerts, mergeAlerts, visibleAlerts, isReportHeadline } from '../src/engine/reportwatch.js';

const SBER = { name: 'Сбербанк', published: '2026-10-27', profitRub: 1529.9, profitMonths: 9, shares: 22586.948 };
const funds = { SBER, GAZP: { name: 'Газпром', published: '2026-11-27' } };

test('P/E по цене: прибыль за 9 месяцев на год, деление на число акций', () => {
  const c = computePe(SBER, 300);
  assert.ok(Math.abs(c.eps - 90.31) < 0.05); assert.ok(Math.abs(c.pe - 3.3) < 0.06);
  assert.equal(computePe(SBER, 0), null); assert.equal(computePe({ ...SBER, shares: null }, 300), null); assert.equal(computePe({ ...SBER, profitMonths: 15 }, 300), null);
  assert.equal(computePe({ ...SBER, profitRub: -5 }, 300).pe, -1);
});
test('fundChecks считает P/E сам, если в файле его нет; явный pe в файле главнее', () => {
  const r = fundChecks(SBER, divStats([], 300));
  const pe = r.checks.find((c) => c.name === 'P/E');
  assert.equal(pe.status, 'g'); assert.match(pe.text, /Расчёт: цена 300/);
  assert.equal(fundChecks({ ...SBER, pe: 12 }, divStats([], 300)).checks.find((c) => c.name === 'P/E').status, 'y');
  assert.equal(fundChecks(SBER, null).checks.some((c) => c.name === 'P/E'), false);
  assert.equal(fundChecks({ ...SBER, profitRub: -100 }, divStats([], 300)).checks.find((c) => c.name === 'P/E').status, 'r');
});
test('распознавание заголовков об отчётах', () => {
  assert.ok(isReportHeadline('Чистая прибыль Сбербанка по МСФО за 2026 год выросла на 10%'));
  assert.equal(isReportHeadline('Аналитики ожидают рост прибыли Сбербанка по МСФО'), false);
  assert.equal(isReportHeadline('Сбербанк открыл офис в Казани'), false);
});
const xml = '<rss><channel><item><title><![CDATA[Чистая прибыль Сбербанка по МСФО за 2026 год составила 2,3 трлн руб.]]></title><link>https://rbc.ru/1</link><pubDate>Mon, 01 Feb 2027 10:00:00 +0300</pubDate></item><item><title>Без ссылки</title><link>javascript:x</link></item></channel></rss>';
test('parseFeed: заголовок, ссылка, время; небезопасные ссылки отбрасываются', () => {
  const a = parseFeed(xml, 'РБК'); assert.equal(a.length, 1); assert.equal(a[0].s, 'РБК'); assert.ok(a[0].d > 1.7e9);
});
test('оповещение: только заголовки позже отчёта плюс два дня, слияние и скрытие', () => {
  const items = parseFeed(xml, 'РБК').concat([{ t: 'Чистая прибыль Сбербанка по МСФО за 9 месяцев выросла', u: 'https://x.ru/old', s: 'РБК', d: Date.parse('2026-10-28T10:00:00Z') / 1000 }]);
  const found = findAlerts(items, funds);
  assert.equal(found.length, 1); assert.equal(found[0].id, 'SBER'); assert.equal(found[0].url, 'https://rbc.ru/1');
  const merged = mergeAlerts(found, found, funds); assert.equal(merged.length, 1);
  assert.equal(visibleAlerts(merged, funds, ['https://rbc.ru/1']).length, 0); assert.equal(visibleAlerts(merged, funds, []).length, 1);
  const upd = { ...funds, SBER: { ...SBER, published: '2027-02-02' } };
  assert.equal(mergeAlerts(merged, [], upd).length, 0); assert.equal(visibleAlerts(merged, upd, []).length, 0);
});
