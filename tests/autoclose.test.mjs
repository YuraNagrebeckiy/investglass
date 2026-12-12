import test from 'node:test';
import assert from 'node:assert/strict';
import { autoOutcome, autoText } from '../src/engine/autoclose.js';

const T0 = Date.parse('2026-12-12T10:00:00Z');
const bar = (i, o, h, l, c) => ({ t: T0 / 1000 + i * 3600, o, h, l, c, v: 1 });
const rec = (o) => ({ ts: new Date(T0 + 1000).toISOString(), dir: 'long', price: 100, stop: 95, tp: 110, symbol: 'BTC-USDT', ...o });

test('тейк по Long: сработал в первой свече, где цена дошла до тейка', () => {
  const cs = [bar(0, 99, 101, 98, 100), bar(1, 100, 104, 99, 103), bar(2, 103, 111, 102, 109), bar(3, 109, 120, 108, 118)];
  const r = autoOutcome(rec(), cs);
  assert.equal(r.kind, 'tp'); assert.equal(r.price, 110); assert.equal(r.at, (T0 / 1000 + 2 * 3600) * 1000);
});

test('стоп и тейк в одной свече: считается стоп; без касания сделка остаётся открытой', () => {
  assert.equal(autoOutcome(rec(), [bar(0, 99, 101, 98, 100), bar(1, 100, 112, 94, 100)]).kind, 'stop');
  assert.equal(autoOutcome(rec(), [bar(0, 99, 101, 98, 100), bar(1, 100, 104, 97, 103)]), null);
});

test('Short: тейк ниже входа, стоп выше; нет стопа или тейка: ничего не закрывается', () => {
  const s = rec({ dir: 'short', stop: 105, tp: 90 });
  assert.equal(autoOutcome(s, [bar(0, 100, 101, 99, 100), bar(1, 99, 100, 89, 91)]).kind, 'tp');
  assert.equal(autoOutcome(s, [bar(0, 100, 101, 99, 100), bar(1, 101, 106, 100, 105)]).kind, 'stop');
  assert.equal(autoOutcome(rec({ tp: 0 }), [bar(0, 1, 2, 1, 1), bar(1, 1, 2, 1, 1)]), null);
});

test('текст окна: плюс или минус, сумма и процент капитала', () => {
  const win = autoText(rec({ exit: 110 }), 'tp', { net: 9.8, cur: 'USDT', pctEquity: 0.98 });
  assert.equal(win.title, 'Тейк сработал: BTC-USDT'); assert.ok(win.plus);
  assert.match(win.text, /Прибыль \+9,80 USDT \(\+0,98 % капитала\)/);
  const lose = autoText(rec({ exit: 95 }), 'stop', { net: -5.2, cur: '₽', pctEquity: -1 });
  assert.ok(!lose.plus); assert.match(lose.text, /Убыток −5,20 ₽ \(−1,00 % капитала\)/);
  assert.match(autoText(rec(), 'tp', null).text, /результат посчитать не удалось/);
});
