import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose } from '../src/lifelog.js';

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
