import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, neighbors, driversFor, plan, tagHeadline, searchTerms, digestLine, promptBlock, validate, RULES } from '../src/engine/linkgraph.js';

const graph = JSON.parse(readFileSync(new URL('../config/linkgraph.json', import.meta.url), 'utf8'));
const legacy = { items: { GAZPX: { sector: 'Нефть и газ', links: [] }, LKOH: { sector: 'Нефть и газ', links: ['ROSN', 'ZZZZ'] }, AFLT: { sector: 'Транспорт', links: [] }, PHOR: { sector: 'Химия и удобрения', links: ['AKRN'] }, SBER: { sector: 'Финансы', links: [] } } };
const idx = build(graph, legacy);
const alias = (id) => ({ ROSN: ['роснефть'], TATN: ['татнефть'], AKRN: ['акрон'], GAZP: ['газпром'], SNGS: ['сургутнефтегаз'], BTC: ['биткоин', 'bitcoin'] }[id] || []);

test('таблица проходит собственную проверку', () => {
  assert.deepEqual(validate(graph), []);
});

test('проверка находит ошибки: неизвестный драйвер, самоссылку и неверную важность', () => {
  const g = { drivers: { A: { name: 'a', kw: ['a'] } }, sectorDrivers: { X: [['B', 1, 2]] }, groups: [{ id: 'g', rel: 'peer', w: 5, m: ['A', 'B'] }], edges: [{ a: 'A', b: 'A', rel: 'parent', w: 1 }] };
  const bad = validate(g).join('|');
  assert.match(bad, /нет драйвера B/); assert.match(bad, /важность 5/); assert.match(bad, /с самим собой A/);
});

test('связи двусторонние, роли считаются от лица актива', () => {
  assert.equal(neighbors(idx, 'LKOH').find((x) => x.id === 'ROSN').rel, 'peer');
  assert.equal(neighbors(idx, 'RUAL').find((x) => x.id === 'ENPG').rel, 'parent');
  assert.equal(neighbors(idx, 'ENPG').find((x) => x.id === 'RUAL').rel, 'sub');
  assert.equal(neighbors(idx, 'LKOH', { max: 20 }).find((x) => x.id === 'TRNFP').rel, 'supplier');
  assert.equal(neighbors(idx, 'TRNFP', { max: 20 }).find((x) => x.id === 'LKOH').rel, 'customer');
  assert.equal(neighbors(idx, 'SBER').find((x) => x.id === 'SBERP').rel, 'same_issuer');
});

test('порядок соседей: сначала важность, потом тип связи; предел max', () => {
  const n = neighbors(idx, 'SBER', { max: 3 });
  assert.equal(n.length, 3);
  assert.equal(n[0].id, 'SBERP');
  assert.ok(n[0].w >= n[1].w && n[1].w >= n[2].w);
});

test('связи из прежней таблицы добавляются с весом 1, если их нет в новой', () => {
  const n = neighbors(idx, 'LKOH', { max: 20 });
  assert.equal(n.find((x) => x.id === 'ZZZZ').w, 1);
  assert.equal(n.find((x) => x.id === 'ROSN').w, 2);
});

test('драйверы: отрасль, переопределение по активу и крипта', () => {
  const lk = driversFor(idx, { id: 'LKOH', market: 'stock' });
  assert.deepEqual(lk.map((d) => [d.id, d.sign, d.w]), [['OIL', 1, 3], ['USDRUB', 1, 2], ['SANCT', -1, 2]]);
  const af = driversFor(idx, { id: 'AFLT', market: 'stock' });
  assert.deepEqual(af.map((d) => [d.id, d.sign, d.w]), [['FUEL', -1, 3], ['SANCT', -1, 3], ['USDRUB', -1, 1]]);
  const eth = driversFor(idx, { id: 'ETH-USDT', market: 'crypto' });
  assert.deepEqual(eth.map((d) => d.id), ['CRYPTOREG', 'ETF', 'FED']);
});

test('крипта: биткоин лидер, альткоины от него зависят', () => {
  assert.equal(neighbors(idx, 'ETH-USDT').find((x) => x.id === 'BTC').rel, 'leader');
  assert.equal(neighbors(idx, 'BTC', { max: 20 }).find((x) => x.id === 'DOGE').rel, 'follower');
});

test('план поиска и метки заголовка: связанные активы и драйверы', () => {
  const p = plan(idx, { id: 'LKOH', name: 'ЛУКОЙЛ', market: 'stock' }, { aliasOf: alias });
  assert.equal(p.sector, 'Нефть и газ');
  assert.ok(p.linked.some((l) => l.id === 'ROSN' && l.aliases.includes('роснефть')));
  const t1 = tagHeadline(p, 'Роснефть сообщила о росте добычи');
  assert.deepEqual(t1.map((t) => t.type + ':' + t.id), ['linked:ROSN']);
  const t2 = tagHeadline(p, 'Нефть Brent подешевела, ОПЕК+ обсуждает квоты');
  assert.deepEqual(t2.map((t) => t.type + ':' + t.id), ['driver:OIL']);
  assert.deepEqual(tagHeadline(p, 'Погода в Москве'), []);
  assert.ok(searchTerms(p).some((x) => x.type === 'driver' && x.id === 'SANCT'));
});

test('текст для модели: правила, связи, знаки и весa попадают в запрос', () => {
  const p = plan(idx, { id: 'AFLT', name: 'Аэрофлот', market: 'stock' }, { aliasOf: alias });
  const line = digestLine(p);
  assert.match(line, /^AFLT \(Транспорт\)\./);
  assert.match(line, /FUEL «Топливо для транспорта» \(рост драйвера плох для актива, важность 3\)/);
  const block = promptBlock([p, plan(idx, { id: 'LKOH', market: 'stock' }, { aliasOf: alias })]);
  assert.ok(block.startsWith(RULES));
  assert.match(block, /Таблица связей:\nAFLT/);
  assert.match(block, /\nLKOH \(Нефть и газ\)\. Связи: /);
  assert.match(RULES, /rel=linked, ref=тикер/);
});

test('актив без связей и драйверов не ломает план', () => {
  const p = plan(idx, { id: 'NOPE', market: 'stock' });
  assert.deepEqual([p.linked, p.drivers], [[], []]);
  assert.match(digestLine(p), /Связи: нет\. Драйверы: нет\./);
});

const POS = {
  OIL: ['Нефть Brent подорожала', 'ОПЕК+ сохранит квоты', 'Цены на нефтяное сырьё растут'], GAS: ['Экспорт газа по газопроводу вырос', 'Поставки СПГ увеличатся'], USDRUB: ['Курс рубля ослаб к доллару', 'Девальвация рубля ускорилась'],
  KEYRATE: ['ЦБ снизил ключевую ставку', 'Решение ЦБ по ставке'], SANCT: ['США ввели новые санкции', 'Ограничения экспорта удобрений продлены'], GOLD: ['Золото обновило максимум', 'Цена золота выросла'],
  STEEL: ['Цены на сталь упали', 'Металлурги сократили выплавку'], COAL: ['Цены на коксующийся уголь выросли', 'Добыча угля снизилась'], FERT: ['Экспорт удобрений вырос'], MORT: ['Льготная ипотека сохранится', 'Застройщики просят поддержки'],
  FUEL: ['Авиакеросин подорожал', 'Цены на топливо выросли'], CONSUMER: ['Потребительский спрос слабеет', 'Розничные продажи упали'], POWER: ['Тарифы на электроэнергию вырастут'], CRYPTOREG: ['Регулирование криптовалют ужесточат', 'SEC подала иск'], ETF: ['Приток в спотовые ETF вырос'], FED: ['ФРС сохранила ставку'],
};
const NEG = ['Новый угол зрения на рынок', 'Угол атаки самолёта изменили', 'Ставки на спорт выросли', 'Льготные билеты в кино', 'Нефтехимия: запущен завод', 'Прокат фильмов вырос', 'Цены стали расти', 'Золотой паспорт отменили', 'Погода в Москве'];

test('слова драйверов находят реальные заголовки и не срабатывают на ложные', () => {
  const dr = graph.drivers, p = (ids) => ({ linked: [], drivers: ids.map((id) => ({ id, name: dr[id].name, kw: dr[id].kw, sign: 1, w: 1 })) });
  for (const [id, titles] of Object.entries(POS)) for (const title of titles) assert.ok(tagHeadline(p([id]), title).some((x) => x.id === id), `${id}: «${title}»`);
  const all = p(Object.keys(dr));
  for (const title of NEG) assert.deepEqual(tagHeadline(all, title).map((x) => x.id), [], `ложное срабатывание: «${title}»`);
});

test('каждый драйвер таблицы имеет проверочный заголовок', () => {
  const miss = Object.keys(graph.drivers).filter((d) => !POS[d] && !['ALUM', 'TITAN', 'DIAMOND', 'ITDEMAND', 'FISH', 'AUTO', 'HEALTH'].includes(d));
  assert.deepEqual(miss, []);
});

test('непроверенная связь Газпром-удобрения из прежней таблицы не возвращается', () => {
  const lg = { items: { PHOR: { sector: 'Химия и удобрения', links: ['AKRN', 'GAZP'] }, AKRN: { sector: 'Химия и удобрения', links: ['PHOR', 'GAZP'] } } };
  const ix = build(graph, lg);
  assert.equal(neighbors(ix, 'PHOR', { max: 20 }).some((x) => x.id === 'GAZP'), false);
  assert.equal(neighbors(ix, 'AKRN', { max: 20 }).some((x) => x.id === 'GAZP'), false);
});

test('проверенные владельцы: АФК-МТС, АФК-Сегежа, МТС-МТС-Банк; Распадская без выдуманных поставок', () => {
  const nb = (a, b) => neighbors(idx, a, { max: 30 }).find((x) => x.id === b);
  assert.deepEqual([nb('MTSS', 'AFKS').rel, nb('MTSS', 'AFKS').w], ['parent', 3]);
  assert.deepEqual([nb('SGZH', 'AFKS').rel, nb('SGZH', 'AFKS').w], ['parent', 3]);
  assert.deepEqual([nb('MBNK', 'MTSS').rel, nb('MBNK', 'MTSS').w], ['parent', 3]);
  assert.equal(nb('RASP', 'CHMF'), undefined);
  assert.equal(nb('LKOH', 'TRNFP').rel, 'supplier');
  assert.equal(nb('TRNFP', 'LKOH').rel, 'customer');
});
