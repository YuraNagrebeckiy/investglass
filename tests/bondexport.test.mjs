import test from 'node:test';
import assert from 'node:assert/strict';
import { bondExport, bondCount, exportText, EXPORT_NAME } from '../src/engine/bondexport.js';

const state = {
  v: 2, wallet: { RUB: 5 }, external: 100000, ops: [{ type: 'bondbuy', amount: -1000, note: 'секрет' }], totals: { fees: 1 },
  brokers: [
    { key: 'b1', name: 'ВТБ Мой онлайн', cash: { RUB: 777 }, bonds: { RU000A0AAA01: { name: 'ГК Самолет БО-П12', qty: 5, basis: 4900, lots: [{ qty: 5, ts: 1 }] }, RU000A0ZERO0: { name: 'Пустой', qty: 0 } } },
    { key: 'b2', name: 'Другой', cash: { RUB: 1 }, bonds: { RU000A0AAA01: { name: 'ГК Самолет БО-П12', qty: 3 }, SU26238RMFS4: { name: 'ОФЗ 26238', qty: 2 } } },
    { key: 'b3', name: 'Без облигаций', cash: { RUB: 9 } },
  ],
};

test('выгрузка: только выпуски и количество, без денег, налогов и журнала; пустые позиции и брокеры без облигаций пропускаются', () => {
  const e = bondExport(state, Date.UTC(2027, 0, 1));
  assert.deepEqual(e.brokers.map((b) => b.key), ['b1', 'b2']);
  assert.deepEqual(e.brokers[0].bonds, { RU000A0AAA01: { name: 'ГК Самолет БО-П12', qty: 5 } });
  const s = JSON.stringify(e);
  for (const w of ['cash', 'wallet', 'ops', 'basis', 'lots', 'секрет', '777']) assert.ok(!s.includes(w), w);
  assert.equal(e.exportedAt, '2027-01-01T00:00:00.000Z');
  assert.equal(bondCount(e), 2);
});

test('выгрузка: пустой или повреждённый кабинет даёт пустой список, а не ошибку; текст читается как JSON', () => {
  assert.deepEqual(bondExport(null).brokers, []);
  assert.deepEqual(bondExport({}).brokers, []);
  assert.deepEqual(bondExport({ brokers: [{ key: 'x', bonds: { A: { qty: 'abc' } } }] }).brokers, []);
  assert.equal(JSON.parse(exportText(state, 0)).brokers.length, 2);
  assert.equal(EXPORT_NAME, 'cabinet.json');
});
