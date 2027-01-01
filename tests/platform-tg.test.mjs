import test from 'node:test';
import assert from 'node:assert/strict';
import { tagText, tagTelegramRequest } from '../src/platform.js';

test('метка добавляется к первой строке, если её нет в первых двух строках', () => {
  assert.equal(tagText('Привет', 'PC'), 'Привет · PC');
  assert.equal(tagText('Первая\nВторая\nТретья', 'Web'), 'Первая · Web\nВторая\nТретья');
  assert.equal(tagText('Заголовок · PC\nтекст', 'PC'), 'Заголовок · PC\nтекст');
  assert.equal(tagText('Биржа - OKX-Web Сделка №006\nвход', 'Web'), 'Биржа - OKX-Web Сделка №006\nвход');
  assert.equal(tagText('Строка\nдепозит 5 000 USDT Web\nещё', 'Web'), 'Строка\nдепозит 5 000 USDT Web\nещё');
});
test('пустая метка и пустой текст ничего не меняют; слова внутри других слов меткой не считаются', () => {
  assert.equal(tagText('Текст', ''), 'Текст');
  assert.equal(tagText('', 'PC'), '');
  assert.equal(tagText('Web3 и PCI\nстрока', 'PC'), 'Web3 и PCI · PC\nстрока');
});
test('запрос sendMessage (URLSearchParams): текст получает метку, остальные поля целы', () => {
  const body = new URLSearchParams({ chat_id: '5', text: 'Идея устарела: TAO', reply_to_message_id: '9' });
  const r = tagTelegramRequest('https://api.telegram.org/bot123:AAA/sendMessage', { method: 'POST', body }, 'PC');
  assert.equal(r.body.get('text'), 'Идея устарела: TAO · PC');
  assert.equal(r.body.get('chat_id'), '5'); assert.equal(r.body.get('reply_to_message_id'), '9'); assert.equal(body.get('text'), 'Идея устарела: TAO');
});
test('запрос sendPhoto (FormData): подпись получает метку, файл сохраняется; без подписи ничего не меняется', () => {
  const fd = new FormData(); fd.append('chat_id', '5'); fd.append('photo', new Blob(['x']), 'chart.png'); fd.append('caption', 'Подпись');
  const r = tagTelegramRequest('https://api.telegram.org/bot123:AAA/sendPhoto', { method: 'POST', body: fd }, 'Web');
  assert.equal(r.body.get('caption'), 'Подпись · Web'); assert.equal(r.body.get('photo').name, 'chart.png'); assert.equal(r.body.get('chat_id'), '5');
  const fd2 = new FormData(); fd2.append('chat_id', '5'); fd2.append('photo', new Blob(['x']), 'chart.png');
  const init2 = { method: 'POST', body: fd2 };
  assert.equal(tagTelegramRequest('https://api.telegram.org/bot123:AAA/sendPhoto', init2, 'Web'), init2);
});
test('чужие адреса, другие методы Telegram и пустая метка запрос не меняют', () => {
  const init = { method: 'POST', body: new URLSearchParams({ text: 'т' }) };
  assert.equal(tagTelegramRequest('https://example.com/sendMessage', init, 'PC'), init);
  assert.equal(tagTelegramRequest('https://api.telegram.org/bot1:A/getUpdates', init, 'PC'), init);
  assert.equal(tagTelegramRequest('https://api.telegram.org/bot1:A/sendMessage', init, ''), init);
});
