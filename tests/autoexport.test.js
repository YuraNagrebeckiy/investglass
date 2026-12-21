import test from 'node:test';
import assert from 'node:assert/strict';
import { toCsv, num, tradeCols, tradeRows, decisionCols, decisionRows, opCols, opRows, kindRu, fileName, inPeriod } from '../src/engine/autoexport.js';

const TZ = 'UTC';
const open1 = { id: 'k1', status: 'open', symbol: 'LINK-USDT', name: 'LINK', dir: 'short', hz: 'long', entry: 7.17, qty: 10, feeIn: 0.07, stop: 7.6, tp: 6.1, openedAt: 1700000000 };
const closed1 = { id: 'k2', status: 'closed', symbol: 'PHOR', name: 'ФосАгро; ао', dir: 'long', hz: 'mid', entry: 50, qty: 20, feeIn: 1, exit: 55, exitT: 1700003600, exitReason: 'tp', feeOut: 1.1, gross: 100, net: 97.9, pnlR: 1.9, openedAt: 1699990000 };
const render = (cols, rows) => toCsv(cols, rows).replace(/^\ufeff/, '').split('\r\n');

test('CSV: BOM, разделитель, экранирование кавычек и точки с запятой, десятичная запятая', () => {
  const s = toCsv([{ title: 'A', get: (r) => r.a }, { title: 'Б', get: (r) => r.b }], [{ a: 'x;y', b: 'он сказал "да"' }, { a: num(1.5), b: '' }]);
  assert.equal(s.charCodeAt(0), 0xfeff);
  assert.deepEqual(s.slice(1).split('\r\n').slice(0, 3), ['A;Б', '"x;y";"он сказал ""да"""', '1,5;']);
  assert.equal(num(null), ''); assert.equal(num(NaN), ''); assert.equal(num(0.1 + 0.2, 4), '0,3');
});
test('сделки: открытая и закрытая, причина, итог, R, валюта по рынку', () => {
  const rows = tradeRows({ crypto: [open1], moex: [closed1] }, null), L = render(tradeCols(TZ), rows);
  assert.equal(L.length, 4);
  assert.match(L[2], /^k2;Мосбиржа;PHOR;"ФосАгро; ао";Long;mid;закрыта;/);
  assert.match(L[2], /;тейк;1,1;100;97,9;1,9;RUB;текущий$/);
  assert.match(L[1], /^k1;Крипта;LINK-USDT;LINK;Short;long;открыта;/); assert.match(L[1], /;USDT;текущий$/);
});
test('архивная сделка помечается в выгрузке', () => {
  const L = render(tradeCols(TZ), tradeRows({ moex: [{ ...closed1, archived: true }] }, null));
  assert.match(L[1], /;RUB;прошлый \(архив\)$/);
});
test('период: старые закрытые отсекаются, открытые остаются', () => {
  const from = 1700003000 * 1000, rows = tradeRows({ crypto: [open1], moex: [closed1, { ...closed1, id: 'old', exitT: 1600000000, openedAt: 1599990000 }] }, from);
  assert.deepEqual(rows.map((r) => r.p.id).sort(), ['k1', 'k2']);
  assert.equal(inPeriod(5, null), true); assert.equal(inPeriod(5, 10), false);
});
test('решения: вход, выход, отказ с понятной причиной', () => {
  const ds = { crypto: [
    { key: 'crypto:LINK-USDT:long:short', kind: 'skip:chased', at: 1700000300000, text: 'Цена ушла' }, { key: 'k1', kind: 'open', at: 1700000200000, verdict: 'SHORT', strength: 80, price: 7.17 },
    { key: 'k2', kind: 'close:tp', at: 1700000100000, net: 97.9 }] };
  const L = render(decisionCols(TZ), decisionRows(ds, null));
  assert.match(L[1], /;Отказ входа;LINK-USDT;.*;цена ушла от зоны входа дальше допустимого;/);
  assert.match(L[2], /;ВХОД;/); assert.match(L[2], /SHORT, сила 80, цена 7.17/); assert.match(L[3], /;ВЫХОД: тейк;/); assert.match(L[3], /итог 97,9/);
  assert.equal(kindRu('close:stop_gap'), 'ВЫХОД: стоп с гэпом');
});
test('операции кабинета: подписи, прибыль, остатки до и после, порядок от новых', () => {
  const ops = [{ ts: 1000, type: 'start', cur: 'RUB', amount: 100000, note: 'Стартовый баланс' },
    { ts: 3000, type: 'bondcoupon', cur: 'RUB', amount: 245.1, gain: 40.85, broker: 'ВТБ', note: 'Купон', bal: { before: { RUB: 431572.8 }, after: { RUB: 431812.59 } } }];
  const L = render(opCols(TZ), opRows(ops, null));
  assert.match(L[1], /^01\.01\.1970 00:00;Купон по облигации;ВТБ;RUB;245,1;;40,85;RUB 431572,8 → 431812,59;Купон$/);
  assert.match(L[2], /;Старт;/);
  assert.equal(opRows(ops, 2000).length, 1);
});
test('пустые данные: только заголовок; имя файла', () => {
  assert.equal(render(tradeCols(TZ), []).length, 2);
  assert.equal(fileName('trades', Date.parse('2026-12-21T05:00:00Z')), 'autotrade-trades-2026-12-21.csv'); assert.equal(fileName('json', 0), 'autotrade-json-1970-01-01.json');
});
