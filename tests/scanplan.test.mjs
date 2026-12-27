import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, normStyle, volMin, passCrypto, passLiquid, normLevels, readStyle, readLevels, saveStyle, saveLevels, FX_BCS, classCounts, makeFeed, labelOf } from '../src/engine/scanplan.js';

const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test('стили: пороги оборота и значение по умолчанию', () => {
  assert.equal(volMin('conservative', 'crypto'), 2e6);
  assert.equal(volMin('balanced', 'crypto'), 1e6);
  assert.equal(volMin('aggressive', 'crypto'), 5e5);
  assert.equal(volMin('aggressive', 'stock'), 0);
  assert.equal(normStyle('что-то'), 'conservative');
  assert.equal(normStyle('constructor'), 'conservative');
  assert.equal(Object.keys(STYLES).length, 3);
});

test('фильтры оборота: крипта требует оборот, акции допускают отсутствие данных', () => {
  assert.equal(passCrypto({ vol: 1.5e6 }, 1e6), true);
  assert.equal(passCrypto({ vol: 0 }, 1e6), false);
  assert.equal(passLiquid({ vol: 0 }, 5e6), true);
  assert.equal(passLiquid({ vol: 4e6 }, 5e6), false);
  assert.equal(passLiquid({ vol: 6e6 }, 5e6), true);
  assert.equal(passLiquid({ vol: 1 }, 0), true);
});

test('эшелоны: неверное значение даёт 1 и 2, порядок и повторы убираются', () => {
  assert.deepEqual(normLevels([3, 1, 3]), [1, 3]);
  assert.deepEqual(normLevels([]), [1, 2]);
  assert.deepEqual(normLevels(null), [1, 2]);
  assert.deepEqual(normLevels(['2', 9]), [2]);
});

test('хранилище: чтение и запись стиля и эшелонов', () => {
  const st = mem();
  assert.equal(readStyle(st), 'conservative');
  assert.deepEqual(readLevels(st), [1, 2]);
  saveStyle(st, 'aggressive'); saveLevels(st, [1, 2, 3]);
  assert.equal(readStyle(st), 'aggressive');
  assert.deepEqual(readLevels(st), [1, 2, 3]);
  st.setItem('ig_stock_lv', '{плохо');
  assert.deepEqual(readLevels(st), [1, 2]);
});

test('валютные пары БКС: девять валют', () => {
  assert.equal(FX_BCS.length, 9);
  assert.deepEqual(FX_BCS.map((x) => x.code).sort(), ['AED', 'AMD', 'BYN', 'CNY', 'EUR', 'KGS', 'KZT', 'TRY', 'USD']);
});

test('ход просмотра: список по классам, эшелон в подписи, сброс на новый горизонт', () => {
  const assets = [
    { id: 'BTC-USDT', name: 'BTC', market: 'crypto' }, { id: 'ETH-USDT', name: 'ETH', market: 'crypto' },
    { id: 'GMKN', name: 'ГМКНорНик', market: 'stock', level: 1 }, { id: 'ABRD', name: 'АбрауДюрсо', market: 'stock', level: 3 },
    { id: 'USDRUB', name: 'USD/RUB', market: 'fx' },
  ];
  assert.deepEqual(classCounts(assets), { crypto: 2, stock: 2, fx: 1 });
  const f = makeFeed(assets);
  assert.equal(f.note('ГМКНорНик'), true); assert.equal(f.note('BTC'), true); assert.equal(f.note('нет такого'), false);
  assert.equal(f.note('ГМКНорНик'), false);
  const g = f.groups();
  assert.deepEqual(g.map((x) => x.cls), ['crypto', 'stock', 'fx']);
  assert.deepEqual(g.find((x) => x.cls === 'stock').items, ['ГМКНорНик (1 эшелон)']);
  assert.equal(g.find((x) => x.cls === 'crypto').done, 1);
  assert.equal(g.find((x) => x.cls === 'crypto').total, 2);
  f.reset();
  assert.equal(f.groups().every((x) => x.done === 0), true);
  assert.equal(labelOf({ market: 'crypto', name: 'BTC', level: 1 }), 'BTC');
});
