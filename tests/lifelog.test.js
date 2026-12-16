import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, recentStarts, isLoop } from '../src/lifelog.js';

test('причина перезапуска страницы', () => {
  const base = { start: 1000, alive: 61000, vis: 'visible', ended: null };
  assert.equal(diagnose(null, 5e4, 'navigate'), null);
  assert.match(diagnose(base, 70000, 'reload').why, /перезагрузки/);
  assert.match(diagnose({ ...base, vis: 'hidden' }, 70000, 'navigate').why, /выгрузила система/);
  assert.match(diagnose(base, 70000, 'navigate').why, /на экране/);
  assert.match(diagnose({ ...base, ended: 'pagehide' }, 70000, 'navigate').why, /закрыта или выгружена/);
  const d = diagnose(base, 70000, 'navigate');
  assert.equal(d.ranSec, 60); assert.equal(d.gapSec, 9);
});

test('петля перезагрузок: три запуска за пять минут', () => {
  const now = 1_000_000;
  assert.deepEqual(recentStarts([now - 400e3, now - 100e3, now - 10e3, 'x', null], now), [now - 100e3, now - 10e3]);
  assert.equal(isLoop(recentStarts([now - 200e3, now - 100e3], now)), false);
  assert.equal(isLoop(recentStarts([now - 200e3, now - 100e3, now - 5e3], now)), true);
  assert.deepEqual(recentStarts(undefined, now), []);
});
