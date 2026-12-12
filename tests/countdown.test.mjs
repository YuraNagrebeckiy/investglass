import test from 'node:test';
import assert from 'node:assert/strict';
import { nextAt, fmtLeft, countdownText, EVERY_MS } from '../src/engine/watch.js';

test('обратный отсчёт: формат и текст', () => {
  assert.equal(fmtLeft(12 * 60 * 1000 + 40000 - 1), '12:40');
  assert.equal(fmtLeft(-5), '00:00');
  assert.equal(nextAt({ at: 1000 }), 1000 + EVERY_MS);
  assert.equal(nextAt(undefined), null);
  assert.equal(countdownText(false, { at: 1 }, 5), '');
  assert.match(countdownText(true, undefined, 5), /ещё не выполнялся/);
  assert.match(countdownText(true, { at: 1000 }, 1000 + 60000), /через 29:00/);
  assert.match(countdownText(true, { at: 1000 }, 1000 + EVERY_MS + 1), /пора пересматривать/);
});
