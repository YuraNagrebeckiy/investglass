import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCAL_KEYS, roleOf, isPrimary, mayPush, blocksTelegram } from '../src/engine/devrole.js';

test('пульс и снимок настроек автоторговли не синхронизируются между устройствами', () => {
  for (const k of ['ig_autotrade_run', 'ig_autotrade_alive', 'ig_autotrade_cfg_run']) assert.ok(LOCAL_KEYS.includes(k), k);
});
test('основное устройство: по роли или пока идёт торговля; обычное и просмотр нет', () => {
  assert.equal(isPrimary('primary', false), true); assert.equal(isPrimary('', true), true); assert.equal(isPrimary('viewer', true), true);
  assert.equal(isPrimary('', false), false); assert.equal(isPrimary('viewer', false), false);
});
test('просмотр ничего не отправляет в облако и в Telegram; неизвестная роль считается обычной', () => {
  assert.equal(mayPush('viewer'), false); assert.equal(mayPush('primary'), true); assert.equal(mayPush(''), true);
  assert.equal(blocksTelegram('viewer'), true); assert.equal(blocksTelegram('primary'), false);
  assert.equal(roleOf('x'), ''); assert.equal(roleOf('viewer'), 'viewer');
});
