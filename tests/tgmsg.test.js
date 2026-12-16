import test from 'node:test';
import assert from 'node:assert/strict';
import { kindOf, wanted, format, fresh, parseChat, validToken, validChat, explain, TG_DEFAULTS } from '../src/engine/tgmsg.js';
const TOKEN = '123456789:AAEhBOweik6ad9r_QXmDkJZxKqwertyuiopa';
const on = { ...TG_DEFAULTS, on: true, token: TOKEN, chat: '123456789' };
test('вид уведомления по заголовку', () => {
  assert.equal(kindOf('Автоторговля: вход'), 'entry');
  assert.equal(kindOf('Автоторговля: выход'), 'exit');
  assert.equal(kindOf('Автоторговля выключена'), 'service');
  assert.equal(kindOf('Автоторговля: не хватает выделенных денег'), 'service');
  assert.equal(kindOf('BTC: цена выше 100'), null);
  assert.equal(kindOf(undefined), null);
});
test('что отправлять: входы и выходы по умолчанию, служебные по желанию, без токена и чата ничего', () => {
  assert.ok(wanted('entry', on)); assert.ok(wanted('exit', on)); assert.ok(!wanted('service', on));
  assert.ok(wanted('service', { ...on, service: true }));
  assert.ok(!wanted('entry', { ...on, entries: false })); assert.ok(!wanted('exit', { ...on, exits: false }));
  assert.ok(!wanted('entry', { ...on, on: false })); assert.ok(!wanted('entry', { ...on, token: 'x' })); assert.ok(!wanted('entry', { ...on, chat: '' })); assert.ok(!wanted(null, on));
});
test('проверка токена и чата', () => {
  assert.ok(validToken(TOKEN)); assert.ok(!validToken('abc')); assert.ok(!validToken(''));
  assert.ok(validChat('123456789')); assert.ok(validChat('-1001234567890')); assert.ok(validChat('@my_channel')); assert.ok(!validChat('abc')); assert.ok(!validChat(''));
});
test('текст сообщения', () => {
  const a = format('entry', 'Автоторговля: вход', 'FET Short: в сделку 100 по 0,08039 (виртуально)', Date.UTC(2026, 11, 16, 13, 0));
  assert.match(a, /^🟢 Автоторговля: вход\nFET Short/); assert.match(a, /Виртуальная сделка/);
  assert.match(format('exit', 'Автоторговля: выход', 'FET-USDT: тейк'), /^✅/);
  assert.match(format('exit', 'Автоторговля: выход', 'FET-USDT: стоп с гэпом'), /^🛑/);
  assert.doesNotMatch(format('service', 'Автоторговля выключена', 'ok'), /Виртуальная сделка/);
});
test('одинаковое сообщение не уходит дважды за минуту', () => {
  const m = new Map();
  assert.ok(fresh(m, 'a', 1000)); assert.ok(!fresh(m, 'a', 5000)); assert.ok(fresh(m, 'b', 5000)); assert.ok(fresh(m, 'a', 70000));
});
test('номер чата из getUpdates', () => {
  assert.equal(parseChat({ ok: true, result: [] }), null); assert.equal(parseChat(null), null);
  const r = parseChat({ ok: true, result: [{ message: { chat: { id: 5, first_name: 'A' } } }, { message: { chat: { id: 777, first_name: 'Юрий', last_name: 'Н' } } }] });
  assert.deepEqual(r, { id: '777', title: 'Юрий Н' });
  assert.equal(parseChat({ ok: true, result: [{ channel_post: { chat: { id: -100123, title: 'Канал' } } }] }).id, '-100123');
});
test('понятные причины ошибок', () => {
  assert.equal(explain({ ok: true }), '');
  assert.match(explain({ ok: false, description: 'Unauthorized' }, 401), /токен/);
  assert.match(explain({ ok: false, description: 'Bad Request: chat not found' }, 400), /\/start/);
  assert.match(explain({ ok: false, description: 'Forbidden: bot was blocked by the user' }, 403), /заблокирован/);
  assert.match(explain({ ok: false }, 429), /подождать/);
});
