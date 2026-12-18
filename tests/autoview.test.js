import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize, openRow, closedRow } from '../src/engine/autoview.js';

const acc = (o = {}) => ({ id: 'main', budget: 10000, cash: 10000, realized: 0, fees: 0, ...o });
const open1 = { id: 'a', status: 'open', symbol: 'LINK-USDT', name: 'LINK', dir: 'short', hz: 'long', entry: 100, qty: 10, feeIn: 1, stop: 104, tp: 92, openedAt: 1700000000 };
const closed1 = { id: 'b', status: 'closed', symbol: 'PHOR', dir: 'long', entry: 50, qty: 20, feeIn: 1, exit: 55, exitT: 1700003600, exitReason: 'tp', net: 97.5, pnlR: 1.9, openedAt: 1699990000 };

test('счёт сходится с позициями: нет отклонения', () => {
  const cash = 10000 + 97.5 - (10 * 100 + 1);
  const s = summarize(acc({ cash }), [open1, closed1]);
  assert.equal(s.open.length, 1); assert.equal(s.n, 1); assert.equal(s.wins, 1);
  assert.equal(s.invested, 1000); assert.equal(s.realized, 97.5);
  assert.ok(Math.abs(s.drift) < 1e-9 && s.ok === true);
});
test('расхождение денег и позиций помечается', () => {
  const s = summarize(acc({ cash: 9000 }), [open1, closed1]);
  assert.equal(s.ok, false); assert.ok(Math.abs(s.drift) > 90);
});
test('нет счёта: итоги по позициям, проверка не выполняется', () => {
  const s = summarize(null, [open1]);
  assert.equal(s.free, null); assert.equal(s.ok, null); assert.equal(s.drift, null); assert.equal(s.invested, 1000);
});
test('пустое хранилище: нули без ошибок', () => {
  const s = summarize(acc(), []);
  assert.equal(s.open.length, 0); assert.equal(s.n, 0); assert.equal(s.ok, true);
});
test('строки для показа: время в мс, причина выхода по-русски, результат и R', () => {
  const o = openRow(open1), c = closedRow(closed1);
  assert.equal(o.at, 1700000000000); assert.equal(o.notional, 1000); assert.equal(o.review, false);
  assert.equal(c.reason, 'тейк'); assert.equal(c.net, 97.5); assert.equal(c.at, 1700003600000); assert.equal(c.name, 'PHOR');
  assert.equal(closedRow({ ...closed1, exitReason: 'stop_gap' }).reason, 'стоп с гэпом');
  assert.equal(openRow({ ...open1, status: 'review' }).review, true);
});
test('закрытые идут от новых к старым', () => {
  const s = summarize(acc({ cash: 10000 + 97.5 + 10 - (1001) }), [open1, closed1, { ...closed1, id: 'c', exitT: 1700009999, net: 10 }]);
  assert.deepEqual(s.closed.map((p) => p.id), ['c', 'b']);
});
