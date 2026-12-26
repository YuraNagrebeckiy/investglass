import assert from 'node:assert/strict';
import test from 'node:test';
import { dealCard, dealNo, money, signed } from '../src/engine/tgcard.js';

const zec = { id: 'crypto:ZEC-USDT:short:long:1798106400', symbol: 'ZEC-USDT', name: 'ZEC', dir: 'long', openedAt: 1798111800, exitT: 1798150500, entry: 750.485055, qty: 1.98876, stop0: 724.9186708382213, tp0: 801.6178233235574, feeRate: 0.001, feeIn: 1.4925346579818002, feeOut: 1.5942254623129581, funding: 0.15292371144, fundingRate8h: 0.0001, margin: 298.50693159636, lev: 5, exit: 801.6178233235574, exitReason: 'tp', gross: 101.69080433115813, net: 98.45112049942337, assumptions: { slip: 0.0005 }, analysis: { ctx: { score: 89 } } };
const dep = [{ name: 'OKX', cur: 'USDT', budget: 3000, realized: 98.45112049942337 }];

test('форматы денег', () => { assert.equal(money(1492.5346), '1 492,53'); assert.equal(signed(-0.001), '0,00'); assert.equal(signed(-47.9866), '−47,99'); });
test('вход: свои деньги, объёмы, стоп и цель в деньгах и на залог', () => {
  const c = dealCard('entry', zec, { broker: 'OKX', no: '001', tfs: '4h старший, 1h основной', deposits: dep }).caption;
  assert.match(c, /^Биржа - OKX Сделка №001\n🟢 Автоторговля: вход \d\d\/\d\d\/26 \d\d:\d\d\nZEC-USDT \(#ZEC\) · LONG · краткосрок/);
  assert.match(c, /Вход в сделку 750\.49 \(750,485055\) USDT/); assert.match(c, /стоп 724\.92 \(−54,50 USDT, −18,26% на залог\)/); assert.match(c, /цель 801\.62 \(\+98,60 USDT, \+33,03% на залог\)/);
  assert.match(c, /Свои деньги \(залог\) 298,51 USDT/); assert.match(c, /Объём входа \(с плечом ×5\) 1 492,53 USDT/); assert.match(c, /Объём на выходе по тейку 1 594,23 USDT/); assert.match(c, /Комиссии по тейку 3,09 USDT/); assert.match(c, /Фандинг ≈ 0,15 USDT за каждые 8 ч \(0,01% от объёма\)/);
  assert.match(c, /Оценка при входе 89 из 100 \(хороший\)/); assert.match(c, /Графики: 4h старший, 1h основной\./);
});
test('выход: фактические суммы и состояние депозитов', () => {
  const r = dealCard('exit', zec, { broker: 'OKX', no: '001', tfs: '4h старший, 1h основной', deposits: dep }), c = r.caption;
  assert.match(c, /^Биржа - OKX Закрытие сделки №001\n✅ Автоторговля: выход/); assert.match(c, /Выход из сделки по тейку: 801\.62 \(801,617823\) USDT/);
  assert.match(c, /Объём на выходе 1 594,23 USDT/); assert.match(c, /Комиссии 3,09 USDT/); assert.match(c, /Фандинг 0,15 USDT/);
  assert.match(c, /\+6,81% ; \+101,69 USDT \(до расходов\)\./); assert.match(c, /\+32,98% на залог 298,51 USDT \(после комиссий и фандинга, до налогов\)\./); assert.match(c, /Чистая прибыль: \+98,45 USDT\./);
  assert.equal(r.deposits, '💰 Состояние депозитов\nБрокер - OKX — 3 000 USDT + 98,45 USDT = 3 098,45 USDT');
});
test('выход с убытком: чистый убыток и красный значок', () => {
  const ena = { ...zec, id: 'crypto:ENA-USDT:mid:long:1', symbol: 'ENA-USDT', entry: 0.13200597, qty: 10050.3, exit: 0.12755619, exitReason: 'manual_close', gross: -44.72162, net: -47.98659, feeIn: 1.3267, feeOut: 1.28198, funding: 0.65628, margin: 265.3399 };
  const c = dealCard('exit', ena, { broker: 'OKX', no: '002' }).caption;
  assert.match(c, /^Биржа - OKX Закрытие сделки №002\n🔻/); assert.match(c, /принудительно вручную/); assert.match(c, /−18,08% на залог 265,34 USDT/); assert.match(c, /Чистый убыток: −47,99 USDT\./);
});
test('без плеча (Мосбиржа): без слов про залог и фандинг', () => {
  const s = { id: 'stock:SBER:mid:long:1', name: 'Сбербанк', dir: 'long', openedAt: 1798111800, entry: 300, qty: 10, stop0: 290, tp0: 330, feeRate: 0.001, feeIn: 3, margin: 3000, lev: 1, assumptions: { slip: 0.0005 } };
  const c = dealCard('entry', s, { broker: 'ВТБ Базовый', no: '001', tfs: '1d, 4h' }).caption;
  assert.match(c, /^Брокер - ВТБ Базовый Сделка №001/); assert.match(c, /Свои деньги 3 000,00 RUB/); assert.doesNotMatch(c, /залог|плечом|Фандинг/); assert.match(c, /на вложенные/);
});
test('номер сделки: по времени открытия, архив не считается', () => {
  const a = { id: 'a', openedAt: 10 }, b = { id: 'b', openedAt: 20 }, old = { id: 'o', openedAt: 5, archived: true };
  assert.equal(dealNo([old, a, b], a), '001'); assert.equal(dealNo([old, a, b], b), '002');
});
