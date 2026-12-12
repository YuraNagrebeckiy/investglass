import test from 'node:test';
import assert from 'node:assert/strict';
import { hitKey, keysOf, newKeys, badgeCount, dueNow, loadWatch, saveWatch, loadHits, saveHits, EVERY_MS } from '../src/engine/watch.js';
import { judge, HZ } from '../src/engine/scan.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const mk = (closes, w = 0.5) => closes.map((c, i) => ({ t: i, o: i ? closes[i - 1] : c, h: c + w, l: c - w, c, v: 100 }));
const path = (pts) => { const out = [pts[0]]; for (let k = 1; k < pts.length; k++) { const [a, b] = [pts[k - 1], pts[k]], steps = Math.max(1, Math.round(Math.abs(b - a))); for (let s = 1; s <= steps; s++) out.push(a + ((b - a) * s) / steps); } return out; };
const pad = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i / 3));

test('новые совпадения: базовый просмотр молчит, дальше сообщаются только появившиеся', () => {
  const r = (id) => ({ market: 'stock', id, dir: 'long' });
  assert.equal(hitKey('mid', r('SBER')), 'mid:stock:SBER:long');
  assert.deepEqual(newKeys(undefined, keysOf('mid', [r('A')])), []);
  assert.deepEqual(newKeys(['mid:stock:A:long'], keysOf('mid', [r('A'), r('B')])), ['mid:stock:B:long']);
  assert.deepEqual(newKeys([], ['x']), ['x']);
});

test('цифра на кнопке считает совпадения только по отмеченным горизонтам, просмотр каждые 30 минут', () => {
  const hits = { short: { at: 0, keys: ['a', 'b'] }, mid: { at: 1000, keys: ['c'] }, long: { at: 1000, keys: ['d', 'e', 'f'] } };
  assert.equal(badgeCount({ short: true, mid: false, long: true }, hits), 5);
  assert.equal(badgeCount({ short: false, mid: false, long: false }, hits), 0);
  assert.deepEqual(dueNow({ short: false, mid: true, long: true }, hits, 1000 + EVERY_MS - 1), []);
  assert.deepEqual(dueNow({ short: false, mid: true, long: true }, hits, 1000 + EVERY_MS), ['mid', 'long']);
  assert.deepEqual(dueNow({ short: true, mid: false, long: false }, {}, 5), ['short']);
});

test('настройки и совпадения сохраняются и читаются, мусор даёт значения по умолчанию', () => {
  const s = mem();
  assert.deepEqual(loadWatch(s), { short: false, mid: false, long: false });
  saveWatch(s, { short: true, long: true }); assert.deepEqual(loadWatch(s), { short: true, mid: false, long: true });
  saveHits(s, { mid: { at: 1, keys: ['k'] } }); assert.deepEqual(loadHits(s), { mid: { at: 1, keys: ['k'] } });
  s.setItem('ig_og_watch', '{bad'); assert.deepEqual(loadWatch(s), { short: false, mid: false, long: false });
});

test('judge: правило структуры включается параметром, Long проходит в восходящей структуре, в нисходящей отсекается', () => {
  const green = (tfs) => () => ({ overall: 'green', indicators: { macd: 'green', ema: 'green', rsi: 'green' }, detail: Object.fromEntries(tfs.map((t) => [t, { ema: 'green' }])), consensus: 1, atr: 3, price: 134, volRatio: 1.2 });
  const upC = mk([...pad, ...path([100, 110, 105, 118, 112, 126, 120, 134]).slice(1)]);
  const dnC = mk([...pad, ...path([100, 90, 95, 82, 88, 74, 80, 66]).slice(1)]);
  const a = { id: 'X', name: 'X', market: 'stock', price: 134, fee: 0.001 };
  const run = (c, o) => judge(a, { '1h': c, '1d': c }, 'mid', { evalFn: green(['1h', '1d']), allowShort: false, ...o });
  assert.ok(run(dnC, {}), 'без параметра structure поведение прежнее');
  assert.equal(run(dnC, { structure: true }), null);
  const ok = run(upC, { structure: true });
  assert.ok(ok && ok.structure && ok.structure.last.dir === 1 && ok.structure.ok !== false);
  assert.equal(HZ.mid.struct.len, 5);
});
