import test from 'node:test';
import assert from 'node:assert/strict';
import { aliasesFor, matchNews, generalNews, titleHas } from '../src/engine/newsmatch.js';

const items = [
  { t: 'Сбербанк повысил прогноз по прибыли на 2026 год', u: 'https://x.ru/1', s: 'РБК', g: 'ru', d: 300 },
  { t: 'Цены на нефть выросли после решения ОПЕК+', u: 'https://x.ru/2', s: 'Интерфакс', g: 'ru', d: 200 },
  { t: 'Bitcoin вернулся выше $100 000', u: 'https://x.com/3', s: 'CoinDesk', g: 'crypto', d: 400 },
  { t: 'Банк России сохранил ключевую ставку', u: 'https://x.ru/4', s: 'Коммерсантъ', g: 'ru', d: 100 },
  { t: 'ЛиМТС вышла на рынок', u: 'https://x.ru/5', s: 'РБК', g: 'ru', d: 50 },
  { t: 'Опасная ссылка', u: 'javascript:alert(1)', s: 'x', g: 'ru', d: 999 },
];
test('акция с известным названием находит свои заголовки', () => {
  const a = aliasesFor({ id: 'SBER', name: 'Сбербанк', market: 'stock' });
  const r = matchNews(items, a); assert.equal(r.length, 1); assert.match(r[0].t, /Сбербанк/);
});
test('поиск по началу слова: «Газпром» находит «Газпрома», «мтс» не находит «ЛиМТС»', () => {
  assert.ok(titleHas('Прибыль Газпрома выросла', 'газпром')); assert.equal(titleHas('ЛиМТС вышла на рынок', 'мтс'), false);
  assert.equal(matchNews(items, ['мтс']).length, 0);
});
test('крипта: символ и название монеты', () => {
  const a = aliasesFor({ id: 'BTC-USDT', name: 'BTC', market: 'crypto' }, { coinName: 'Bitcoin' });
  assert.ok(a.includes('bitcoin') && a.includes('btc')); assert.equal(matchNews(items, a)[0].s, 'CoinDesk');
});
test('для неизвестной бумаги названия берутся из имени без «ПАО» и общих слов', () => {
  const a = aliasesFor({ id: 'ZZZ', name: 'ПАО Банк Пример', market: 'stock' }, { full: 'Публичное акционерное общество Пример-Холдинг' });
  assert.ok(a.includes('пример') && !a.includes('пао') && !a.includes('банк'));
});
test('небезопасные ссылки отбрасываются, общие новости: рынок и крипта разделены', () => {
  assert.equal(matchNews(items, ['опасная']).length, 0);
  assert.deepEqual(generalNews(items, 'stock').map((x) => x.s), ['Интерфакс', 'Коммерсантъ']);
  assert.deepEqual(generalNews(items, 'crypto').map((x) => x.s), ['CoinDesk']);
});
test('металлы и валюты ищутся по русским названиям', () => {
  assert.deepEqual(aliasesFor({ id: 'GLDRUB_TOM', name: 'Золото', market: 'metal' }), ['золот']);
  assert.deepEqual(aliasesFor({ id: 'USDRUB', name: 'USD/RUB', market: 'fx' }), ['доллар']);
});
