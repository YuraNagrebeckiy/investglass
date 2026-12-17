import test from 'node:test';
import assert from 'node:assert/strict';
import { format, notBought, examples, sizeFor, reasonText, REASON_RU, fmtT } from '../src/engine/tgtiers.js';

const NOW = Date.UTC(2026, 11, 17, 9, 0);
const ex = examples(NOW);

test('примеры дают именно три уровня и помечены как тестовые', () => {
  assert.deepEqual(ex.map((e) => e.tier), ['WATCH', 'POTENTIAL', 'TOP']);
  for (const e of ex) { assert.equal(e.want, e.tier); assert.match(e.text, /^🧪 ТЕСТОВЫЙ ПРИМЕР/); assert.ok(e.text.length <= 4096); }
});

test('WATCH: названия, направление, цена со временем, горизонт, счётчики, чего ждём, статус', () => {
  const t = ex[0].text;
  for (const re of [/👁 WATCH/, /Демо-актив \(DEMO-USDT\)/, /Биржа: OKX/, /Направление: LONG/, /котировка 17\.12 12:00 МСК|котировка .*МСК · актуальна/, /Горизонт: среднесрок/, /4h \(основной\), 1d \(подтверждение\), 1h \(уточнение входа\)/, /подтверждают \d+ · нейтральны \d+ · противоречат \d+/, /Причина попадания: Подтверждают:/, /Ждём для перехода на POTENTIAL:/, /НАБЛЮДЕНИЕ\. СДЕЛКУ НЕ ОТКРЫВАТЬ\./, /Вероятность не откалибрована/])
    assert.match(t, re);
  assert.doesNotMatch(t, /Стоп-лосс/);
});

test('POTENTIAL: факторы, зона входа, стоп, цели, R:R, чего не хватает до TOP', () => {
  const t = ex[1].text;
  for (const re of [/🟡 POTENTIAL/, /Положительные факторы:/, /Отрицательные факторы:/, /Зона входа: 99 – 101|Зона входа: 99,00 – 101,00|Зона входа:/, /Стоп-лосс: 96/, /Цель T1 \(1R\): 104/, /Цель T2 \(тейк плана\): 108/, /Прибыль к риску после комиссий: 1,9/, /Чего не хватает до TOP SIGNAL:/, /ПОВЫШЕННОЕ ВНИМАНИЕ\. ТРЕБУЕТСЯ ДОПОЛНИТЕЛЬНОЕ ПОДТВЕРЖДЕНИЕ\./, /пример причины/, /example\.com/])
    assert.match(t, re);
});

test('TOP: объём, состояние рынка, размер позиции, риски, причина, нет обещаний', () => {
  const t = ex[2].text;
  for (const re of [/🏆 TOP SIGNAL/, /Подтверждение объёмом: 1\.30×/, /Состояние рынка: ADX 31/, /Допустимый размер позиции по выделенной сумме: 238/, /Основные риски:/, /Ликвидность и спред не проверяются/, /Причина высшего уровня: выполнены все 17 проверок/, /TOP SIGNAL\. ГОТОВ К РАССМОТРЕНИЮ ВХОДА\./, /не обходит ограничения автоторговли/])
    assert.match(t, re);
  assert.doesNotMatch(t, /гарантирован/i);
});

test('переходы: повышение и понижение показывают прежний и новый уровень и причину', () => {
  const res = ex[2].res;
  const up = format({ kind: 'up', key: 'crypto:DEMO-USDT:mid', tier: 'TOP', from: 'POTENTIAL', at: NOW, reason: 'оценка 70→80' }, res, { name: 'Демо', now: NOW });
  assert.match(up, /⬆ Повышен: POTENTIAL → TOP SIGNAL · оценка 70→80/);
  const down = format({ kind: 'down', key: 'k:A:mid', tier: 'POTENTIAL', from: 'TOP', at: NOW, reason: 'новости против' }, res, { name: 'Демо', now: NOW });
  assert.match(down, /⬇ Понижен: TOP SIGNAL → POTENTIAL/);
});
test('отмена и исключение: короткие сообщения с причиной', () => {
  const c = format({ kind: 'cancel', key: 'crypto:X:mid', tier: null, from: 'TOP', at: NOW, reason: 'направление изменилось: long → short' }, null, { name: 'X', prevDir: 'long' });
  assert.match(c, /^❌ СИГНАЛ ОТМЕНЁН · X · TOP SIGNAL LONG/); assert.match(c, /long → short/);
  const d = format({ kind: 'dropped', key: 'crypto:X:mid', tier: 'REJECTED', from: 'WATCH', at: NOW, reason: 'Актив больше не проходит отбор' }, null, { name: 'X' });
  assert.match(d, /АКТИВ ИСКЛЮЧЁН ИЗ НАБЛЮДЕНИЯ · X \(WATCH → ОТКЛОНЁН\)/);
});

test('нет котировки: цена не подставляется; устаревшая котировка помечена', () => {
  const none = format({ kind: 'enter', key: 'k:A:mid', tier: 'TOP', at: NOW }, { ...ex[2].res, quote: { price: null, at: null, fresh: false } }, { name: 'A', now: NOW });
  assert.match(none, /Котировка: недоступна \(цена не подставляется\)/); assert.doesNotMatch(none, /Цена: /);
  const old = format({ kind: 'enter', key: 'k:A:mid', tier: 'TOP', at: NOW }, { ...ex[2].res, quote: { price: 100, at: NOW - 3 * 3600e3, fresh: false } }, { name: 'A', now: NOW });
  assert.match(old, /НЕ АКТУАЛЬНА, текущей не считать/); assert.match(ex[2].text, /актуальна/);
});

test('новости: источник из ссылки, время из ленты, старая новость помечена, пустая лента не подтверждение', () => {
  assert.match(ex[2].text, /example\.com, 17\.12 10:30 МСК/);
  assert.match(ex[0].text, /отсутствие новостей не считается подтверждением/);
});

test('не куплено: причины из списка ТЗ и неизвестный код выводит текст решения', () => {
  assert.match(notBought('X', 'long', 'no_funds', '', NOW), /недостаточно средств/);
  assert.match(notBought('X', 'short', 'max_open', '', NOW), /лимит открытых позиций/);
  assert.match(notBought('X', 'long', 'chased', '', NOW), /цена ушла от зоны входа/);
  assert.match(notBought('X', 'long', 'entry_red', '', NOW), /дополнительная проверка/);
  assert.match(notBought('X', 'long', 'stopped', '', NOW), /торговля остановлена/);
  assert.match(notBought('X', 'long', 'no_data', '', NOW), /техническая ошибка/);
  assert.equal(reasonText('новый_код', 'текст из журнала'), 'текст из журнала');
  for (const k of ['no_funds', 'bad_limits', 'cash_below_min', 'size_below_min']) assert.ok(REASON_RU[k]);
});

test('размер позиции по риску: считается с комиссиями, ограничивается максимумом и бюджетом', () => {
  const s = sizeFor({ budget: 1000, riskPct: 1, entry: 100, stop: 96, fee: 0 });
  assert.ok(Math.abs(s.notional - 250) < 1e-9 && Math.abs(s.riskAmt - 10) < 1e-9 && !s.capped);
  assert.ok(sizeFor({ budget: 1000, riskPct: 1, entry: 100, stop: 96, fee: 0.001 }).notional < 250);
  assert.equal(sizeFor({ budget: 1000, riskPct: 1, entry: 100, stop: 96, max: 100, fee: 0 }).capped, true);
  assert.equal(sizeFor({ budget: 1000, riskPct: 1, entry: 100, stop: 96, min: 500, fee: 0 }).belowMin, true);
  assert.equal(sizeFor({ budget: 0, riskPct: 1, entry: 100, stop: 96 }), null);
  assert.equal(fmtT(NOW), '17.12 12:00 МСК');
});
