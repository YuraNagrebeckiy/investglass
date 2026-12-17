import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relatedNews, isTrusted, hostOf } from '../src/engine/newsrel.js';
const links = JSON.parse(readFileSync(new URL('../config/links.json', import.meta.url), 'utf8'));
const NOW = Date.UTC(2026, 11, 17, 9, 0), ts = (h) => Math.floor(NOW / 1000) - h * 3600;
const feed = [
  { t: 'Комитет Госдумы решил ввести штрафы за майнинг в ЦОД', u: 'https://www.interfax.ru/a/1', d: ts(1) },
  { t: 'ФосАгро нарастила экспорт удобрений', u: 'https://www.rbc.ru/b/2', d: ts(2) },
  { t: 'Мировые цены на калийные удобрения выросли', u: 'https://www.kommersant.ru/c/3', d: ts(3) },
  { t: 'Акрон запускает новый комплекс', u: 'https://www.interfax.ru/d/4', d: ts(4) },
  { t: 'ФосАгро: слух о допэмиссии', u: 'https://sketchy-blog.example/x', d: ts(1) },
  { t: 'ФосАгро старая новость', u: 'https://www.rbc.ru/old', d: ts(200) },
  { t: 'Биткоин обновил максимум', u: 'https://cointelegraph.com/e', d: ts(2), g: 'crypto' },
  { t: 'ETF на ether привлекли приток', u: 'https://forklog.com/f', d: ts(3), g: 'crypto' },
];
test('домены: проверенные пропускаются, остальные нет', () => {
  assert.ok(isTrusted('https://www.interfax.ru/x') && isTrusted('https://sub.rbc.ru/x') && isTrusted('https://cbr.ru/'));
  assert.ok(!isTrusted('https://sketchy-blog.example/x') && !isTrusted('https://notrbc.ru/x') && !isTrusted('bad'));
  assert.equal(hostOf('https://www.Interfax.ru/p'), 'interfax.ru');
});
test('PHOR: про актив, отрасль и связанный AKRN; чужое и непроверенное не попадает', () => {
  const r = relatedNews(feed, { id: 'PHOR', name: 'ФосАгро ао', market: 'stock' }, links, { now: NOW });
  assert.deepEqual(r.own.map((x) => x.u), ['https://www.rbc.ru/b/2']);
  assert.equal(r.sectorName, 'Химия и удобрения');
  assert.deepEqual(r.sector.map((x) => x.u), ['https://www.kommersant.ru/c/3']);
  assert.ok(r.linkedIds.includes('AKRN'));
  const all = [...r.own, ...r.sector, ...r.linked].map((x) => x.t).join('|');
  assert.ok(!/майнинг|sketchy|старая/.test(all) && !all.includes('слух'));
});
test('без подходящих заголовков группы пусты, общих новостей не подставляется', () => {
  const r = relatedNews([feed[0]], { id: 'PHOR', name: 'ФосАгро ао', market: 'stock' }, links, { now: NOW });
  assert.equal(r.own.length + r.sector.length + r.linked.length, 0);
});
test('крипта: свой актив, сектор, связь с BTC; без дублей между группами', () => {
  const r = relatedNews(feed, { id: 'ETH-USDT', name: 'ETH', market: 'crypto' }, links, { now: NOW });
  assert.ok(r.own.some((x) => /ether|ETF/i.test(x.t)) || r.sector.some((x) => /ETF/i.test(x.t)));
  assert.ok(r.linkedIds.includes('BTC'));
  const urls = [...r.own, ...r.sector, ...r.linked].map((x) => x.u);
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(!relatedNews(feed, { id: 'BTC-USDT', market: 'crypto' }, links, { now: NOW }).linkedIds.length);
});
test('справочник: 97 бумаг, у PHOR и AKRN отрасль и связь', () => {
  assert.equal(Object.keys(links.items).length, 97);
  assert.deepEqual(links.items.PHOR.links.sort(), ['AKRN', 'GAZP']);
  assert.match(relatedNews([], { id: 'PHOR', name: 'ФосАгро', market: 'stock' }, links, { now: NOW }).factors, /удобрен/);
});
