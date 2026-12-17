import test from 'node:test';
import assert from 'node:assert/strict';
import { format, notBought, examples, buildCalc, newsLines, reasonText, REASON_RU, fmtT } from '../src/engine/tgtiers.js';

const NOW = Date.UTC(2026, 11, 17, 9, 0);
const fees = { brokers: [{ id: 'vtb_base', brokerRate: 0.0025, exchangeStock: 0.0003, verify: true }], crypto: { okx: { spot: { taker: 0.001, verify: false } } } };
const ex = examples(NOW, fees, { min: 10000, max: 50000 });
const flat = (s) => s.replace(/[\u00a0\u202f]/g, ' ');

test('примеры: три уровня, помечены тестовыми, подпись не длиннее 1024', () => {
  assert.deepEqual(ex.map((e) => e.tier), ['WATCH', 'POTENTIAL', 'TOP']);
  for (const e of ex) { assert.match(e.caption, /^🧪 ТЕСТОВЫЙ ПРИМЕР/); assert.ok(e.caption.length <= 1030, e.caption.length); assert.ok(e.details && e.details.length <= 4096); }
});
test('подпись: цена со временем, вход/стоп/цель, сумма, комиссия тарифа, прибыль и убыток, срок', () => {
  const c = flat(ex[2].caption);
  for (const re of [/🏆 TOP SIGNAL/, /Демо-актив \(#DEMO\) · SHORT · долгосрок/, /Цена 100 ₽ · котировка .* МСК · актуальна/, /Вход 100 · стоп 104 · цель 92/, /Сумма 30 000 ₽ \(середина диапазона 10000–50000\): 300 шт\. на 30 000 ₽/,
    /Комиссия, ВТБ «Мой онлайн» Базовый: 0,28 % на сторону.*\(ставка не подтверждена договором\)/, /Прибыль по цели: \+/, /Убыток по стопу: −\d.* \(−\d/, /Срок: ориентировочно .* \(грубая оценка по ATR, не прогноз\)/, /Вероятность не откалибрована/])
    assert.match(c, re, String(re));
});
test('второй текст: индикаторы, чего не хватает, новости в группах, оговорки', () => {
  const d = flat(ex[1].details);
  for (const re of [/Индикаторы:/, /Положительные факторы:/, /Чего не хватает:/, /Отрасль: Демо-отрасль/, /Новости про актив:/, /example\.com/, /Про отрасль:\n• заголовков про отрасль нет/, /Связанные активы \(DEMO2\):/, /не обходит ограничения автоторговли/])
    assert.match(d, re, String(re));
});
test('расчёт PHOR: 6 шт, прибыль и убыток с комиссией ВТБ Базовый', () => {
  const res = { market: 'stock', dir: 'short', plan: { entry: 4829, stop: 5065, tp: 4356, atr: 118, rrNet: 1.7 }, tfs: { '1d': { role: 'primary' } } };
  const c = buildCalc(res, { min: 10000, max: 50000 }, fees, 1, '1d');
  assert.equal(c.pos.qty, 6); assert.ok(Math.abs(c.pos.win.net - 2683.69) < 0.1 && Math.abs(c.pos.loss.net + 1582.22) < 0.1);
  assert.deepEqual(c.time.bars, [5, 17]);
});
test('нет суммы или плана: честная пометка вместо чисел', () => {
  const none = buildCalc({ market: 'stock', dir: 'long', plan: null }, {}, fees);
  assert.equal(none.pos, null); assert.match(none.why, /план/);
  const r = { ...ex[2].res }; const m = format({ kind: 'enter', key: 'k:A:short:long', tier: 'TOP', at: NOW }, r, { name: 'A', now: NOW, calc: buildCalc(r, {}, fees, 1) });
  assert.match(m.caption, /не задана сумма входа/);
  const big = buildCalc({ ...r, plan: { ...r.plan, entry: 90000, stop: 93000, tp: 80000 } }, { min: 10000, max: 50000 }, fees, 1);
  assert.equal(big.pos.fits, false); assert.match(big.pos.why, /больше выделенной суммы/);
});
test('котировка: нет — цена не подставляется, устарела — помечена', () => {
  const r = ex[2].res, m1 = format({ kind: 'enter', key: 'k:A:short:long', tier: 'TOP', at: NOW }, { ...r, quote: { price: null, at: null, fresh: false } }, { name: 'A', now: NOW });
  assert.match(m1.caption, /Котировка недоступна, цена не подставляется/);
  const m2 = format({ kind: 'enter', key: 'k:A:short:long', tier: 'TOP', at: NOW }, { ...r, quote: { price: 100, at: NOW - 3 * 3600e3, fresh: false } }, { name: 'A', now: NOW });
  assert.match(m2.caption, /НЕ АКТУАЛЬНА/);
});
test('новости: пустые группы подписаны, неизвестная отрасль указана, общих новостей нет', () => {
  const t = newsLines({ known: true, sectorName: 'Химия и удобрения', factors: 'цены на удобрения', own: [], sector: [], linked: [], linkedIds: ['AKRN'] }).join('\n');
  assert.match(t, /заголовков про актив нет/); assert.match(t, /заголовков про отрасль нет/); assert.match(t, /заголовков про связанные активы нет/);
  assert.match(newsLines({ known: false, own: [] }).join('\n'), /отрасль и связи для этого актива не заданы/);
});
test('лента недоступна: так и сказано, заголовки не выдумываются', () => {
  assert.match(newsLines({ unavailable: true }).join(''), /лента недоступна/);
});
test('хештег в названии: тикер без -USDT, без дефисов', () => {
  const m = format({ kind: 'enter', key: 'crypto:LINK-USDT:short:long', tier: 'TOP', at: NOW }, { ...ex[2].res, id: 'LINK-USDT', market: 'crypto' }, { name: 'LINK', now: NOW });
  assert.match(m.caption, /\nLINK \(#LINK\) · SHORT/); assert.match(m.details, /^LINK \(#LINK\) · /);
  assert.match(format({ kind: 'dropped', key: 'stock:PHOR:short:long', from: 'WATCH', at: NOW }, null, { name: 'ФосАгро ао' }).caption, /ФосАгро ао \(#PHOR\)/);
  assert.match(notBought('ФосАгро ао', 'short', 'no_funds', '', NOW, 'PHOR'), /ФосАгро ао \(#PHOR\) SHORT/);
});
test('переходы, отмена и исключение, не куплено', () => {
  const res = ex[2].res;
  assert.match(format({ kind: 'up', key: 'k:A:short:long', tier: 'TOP', from: 'POTENTIAL', at: NOW, reason: 'оценка 70→80' }, res, { name: 'Д', now: NOW }).caption, /⬆ Повышен: POTENTIAL → TOP SIGNAL/);
  assert.match(format({ kind: 'cancel', key: 'x:X:long:mid', from: 'TOP', at: NOW, reason: 'направление изменилось' }, null, { name: 'X', prevDir: 'long' }).caption, /^❌ СИГНАЛ ОТМЕНЁН · X \(#X\) · TOP SIGNAL LONG/);
  assert.match(format({ kind: 'dropped', key: 'x:X:long:mid', from: 'WATCH', at: NOW, reason: '' }, null, { name: 'X' }).caption, /АКТИВ ИСКЛЮЧЁН/);
  assert.match(notBought('X', 'long', 'no_funds', '', NOW), /недостаточно средств/);
  assert.equal(reasonText('новый', 'текст'), 'текст'); assert.ok(REASON_RU.chased); assert.equal(fmtT(NOW), '17.12 12:00 МСК');
});
