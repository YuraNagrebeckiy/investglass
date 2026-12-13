import test from 'node:test';
import assert from 'node:assert/strict';
import { scanOutcome, levelsFn } from '../src/engine/trade.js';
import { autoOutcome } from '../src/engine/autoclose.js';
import { applyMove } from '../src/engine/moves.js';

const T0 = Date.parse('2026-12-12T10:00:00Z');
const H = 3600;
const bar = (i, o, h, l, c) => ({ t: T0 / 1000 + i * H, o, h, l, c, v: 1 });
const mk = (o) => ({ ts: new Date(T0 + 1000).toISOString(), dir: 'long', price: 100, stop: 95, tp: 110, qty: 1, symbol: 'X', ...o });
const at = (i, extra = 0) => T0 + i * H * 1000 + extra;

test('подтянутый стоп не срабатывает на свече до передвижения', () => {
  const r = mk();
  assert.ok(applyMove(r, 'stop', 98, { reasonId: 'trail', now: at(3) }).ok);
  const cs = [bar(0, 99, 101, 98.5, 100), bar(1, 100, 102, 96, 101), bar(2, 101, 103, 96.5, 102), bar(3, 102, 104, 101, 103)];
  assert.equal(r.stop, 98);
  assert.equal(autoOutcome(r, cs), null);
  assert.equal(scanOutcome(r, cs).status, 'open');
});

test('после передвижения стоп работает по новому уровню и цена выхода равна ему', () => {
  const r = mk();
  applyMove(r, 'stop', 98, { reasonId: 'trail', now: at(3) });
  const cs = [bar(0, 99, 101, 98.5, 100), bar(1, 100, 102, 96, 101), bar(2, 101, 103, 96.5, 102), bar(3, 102, 104, 101, 103), bar(4, 103, 104, 97.5, 99)];
  const o = autoOutcome(r, cs);
  assert.equal(o.kind, 'stop'); assert.equal(o.price, 98); assert.equal(o.at, (T0 / 1000 + 4 * H) * 1000);
});

test('свеча, внутри которой стоп передвинули, проверяется по прежнему уровню', () => {
  const r = mk();
  applyMove(r, 'stop', 98, { reasonId: 'trail', now: at(2, 20 * 60 * 1000) });
  const cs = [bar(0, 99, 101, 98.5, 100), bar(1, 100, 102, 99, 101), bar(2, 101, 103, 97, 102), bar(3, 102, 104, 101, 103)];
  assert.equal(autoOutcome(r, cs), null);
  assert.equal(autoOutcome(r, cs.concat(bar(4, 103, 104, 97.9, 99))).price, 98);
});

test('Short: стоп подтянут вниз, прежний уровень действует до передвижения', () => {
  const r = mk({ dir: 'short', stop: 105, tp: 90 });
  applyMove(r, 'stop', 102, { reasonId: 'trail', now: at(2) });
  const cs = [bar(0, 100, 101, 99, 100), bar(1, 100, 103.5, 98, 99), bar(2, 99, 100, 97, 98)];
  assert.equal(autoOutcome(r, cs), null);
  const o = autoOutcome(r, cs.concat(bar(3, 98, 102.5, 97, 101)));
  assert.equal(o.kind, 'stop'); assert.equal(o.price, 102);
});

test('тейк: отодвинутая цель не даёт задним числом закрыть по старой, а прежняя цель действует до движения', () => {
  const r = mk();
  applyMove(r, 'tp', 120, { reasonId: 'farther', now: at(3) });
  assert.equal(autoOutcome(r, [bar(0, 99, 101, 98, 100), bar(1, 100, 104, 99, 103), bar(2, 103, 108, 102, 107), bar(3, 107, 115, 106, 112)]), null);
  const r2 = mk();
  applyMove(r2, 'tp', 108, { reasonId: 'closer', now: at(3) });
  const o = autoOutcome(r2, [bar(0, 99, 101, 98, 100), bar(1, 100, 104, 99, 103), bar(2, 103, 109, 102, 107), bar(3, 107, 108.5, 106, 108)]);
  assert.equal(o.kind, 'tp'); assert.equal(o.price, 108); assert.equal(o.at, (T0 / 1000 + 3 * H) * 1000);
});

test('без истории движений поведение прежнее; начальный уровень берётся из stop0 или из первого движения', () => {
  const r = mk();
  const cs = [bar(0, 99, 101, 98, 100), bar(1, 100, 112, 94, 100)];
  assert.equal(autoOutcome(r, cs).kind, 'stop');
  assert.deepEqual(levelsFn(r)(0), { stop: 95, tp: 110 });
  const r2 = mk({ stop: 98, moves: [{ ts: new Date(at(3)).toISOString(), kind: 'stop', from: 95, to: 98 }] });
  assert.equal(levelsFn(r2)(T0 / 1000).stop, 95);
  assert.equal(levelsFn(r2)(T0 / 1000 + 3 * H).stop, 98);
  const r3 = mk({ stop: 98, stop0: 94, moves: [{ ts: new Date(at(3)).toISOString(), kind: 'stop', from: 96, to: 98 }] });
  assert.equal(levelsFn(r3)(T0 / 1000).stop, 94);
});
