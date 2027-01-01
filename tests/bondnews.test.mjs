import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, cleanIssuer, issuerAliases, matchItems, worst, reportMessages, cleanReport, plainReport, telegramText, freshItems } from '../src/engine/bondnews.js';

const NOW = Date.UTC(2027, 0, 1, 12) ;
const sec = (h) => NOW / 1000 - h * 3600;

test('уровни заголовков: дефолт критичен, снижение рейтинга это внимание, оферта это инфо, смягчающие слова понижают', () => {
  assert.equal(classify('Компания допустила технический дефолт по облигациям'), 'critical');
  assert.equal(classify('АКРА снизило кредитный рейтинг эмитента'), 'warning');
  assert.equal(classify('Эмитент объявил оферту по выпуску'), 'info');
  assert.equal(classify('Эксперты оценили риски дефолта'), 'warning');
  assert.equal(classify('Магнит открыл новый магазин'), null);
});

test('название эмитента: правовая форма, кавычки и серия отбрасываются', () => {
  assert.equal(cleanIssuer('Публичное акционерное общество «Аэрофлот – российские авиалинии»'), 'аэрофлот российские авиалинии');
  assert.equal(cleanIssuer('ООО "Европлан" БО-001Р-11'), 'европлан');
});

test('что искать в ленте: основа названия, общие слова не берутся', () => {
  assert.deepEqual(issuerAliases('ПАО «Аэрофлот»'), ['аэрофл']);
  assert.ok(issuerAliases('Томская область').includes('томск'));
  assert.deepEqual(issuerAliases('Российская Федерация'), []);
  assert.deepEqual(issuerAliases('', 'Магнит5Р06'), ['магнит']);
  assert.deepEqual(issuerAliases('', 'Челя634004'), []);
});

test('поиск в ленте: склонения находятся, чужие слова нет, старые и дубли отбрасываются, новые первыми', () => {
  const feed = [
    { t: 'Аэрофлот снизил прогноз, рейтинг под наблюдением', u: 'u1', d: sec(5) },
    { t: 'Рейс Аэрофлота задержан', u: 'u2', d: sec(2) },
    { t: 'Аэрофлот старая новость', u: 'u3', d: sec(24 * 30) },
    { t: 'Рейс Аэрофлота задержан', u: 'u4', d: sec(1) },
    { t: 'Теплоаэрофлотилия', u: 'u5', d: sec(1) },
    { t: 'Про Магнит', u: 'u6', d: sec(1) },
  ];
  const r = matchItems(feed, ['аэрофл'], { now: NOW, days: 14 });
  assert.deepEqual(r.map((x) => x.u), ['u2', 'u1']);
  assert.equal(r[1].level, 'warning');
  assert.equal(worst(r), 'warning');
  assert.deepEqual(matchItems(feed, [], { now: NOW }), []);
});

test('отчёт: запрос содержит только заголовки и запрет выдумок, ответ очищается', () => {
  const m = reportMessages({ name: 'Аэрофл2Б02', issuer: 'Аэрофлот' }, [{ t: 'Заголовок один', d: sec(1), s: 'РБК' }]);
  assert.equal(m.length, 2);
  assert.match(m[0].content, /Не выдумывай/);
  assert.match(m[1].content, /1\. .*Заголовок один \(РБК\)/);
  assert.equal(cleanReport('<think>рассуждение</think>**Отчёт:** Рейтинг снижен, проверьте сообщение агентства.'), 'Рейтинг снижен, проверьте сообщение агентства.');
  assert.equal(cleanReport('ок'), '');
  assert.ok(cleanReport('слово '.repeat(400)).length <= 900);
});

test('текст для Telegram: с отчётом модели и без, ограничен по длине, с оговоркой', () => {
  const items = [{ t: 'Рейтинг снижен', u: 'https://x/1', d: sec(1), level: 'warning' }];
  const a = telegramText([{ name: 'Аэрофл2Б02', issuer: 'Аэрофлот', level: 'warning', items, ai: 'Агентство снизило рейтинг. Проверьте сообщение.' }], { at: NOW });
  assert.match(a, /Аэрофл2Б02 \(Аэрофлот\): 🟠 внимание/);
  assert.match(a, /Агентство снизило рейтинг/);
  assert.match(a, /https:\/\/x\/1/);
  assert.match(a, /проверьте первоисточник/);
  const b = telegramText([{ name: 'Х', level: 'critical', items }], { at: NOW });
  assert.match(b, /🔴 .*Рейтинг снижен/s);
  const many = telegramText(Array.from({ length: 60 }, (_, i) => ({ name: 'Бумага' + i, level: 'warning', items: [{ t: 'Длинный заголовок '.repeat(10), u: 'https://x/' + i, d: sec(1), level: 'warning' }] })), { at: NOW });
  assert.ok(many.length <= 4100);
  assert.equal(plainReport({}, []), 'Новых заголовков нет.');
});

test('новые для отправки: только с признаком не ниже порога и ещё не отправленные', () => {
  const items = [{ t: 'a', u: 'u1', level: 'critical' }, { t: 'b', u: 'u2', level: 'warning' }, { t: 'c', u: 'u3', level: 'info' }, { t: 'd', u: 'u4', level: null }];
  assert.deepEqual(freshItems(items, new Set(['u1'])).map((x) => x.u), ['u2']);
  assert.deepEqual(freshItems(items, new Set(), 'info').map((x) => x.u), ['u1', 'u2', 'u3']);
});
