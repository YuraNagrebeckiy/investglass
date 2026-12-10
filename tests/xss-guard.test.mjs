// Охранный тест: во внешних данных не должно остаться вставок в HTML без экранирования.
// Проверяются шаблонные строки в screener.js, journal.js и ui.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const RISKY = /\$\{\s*(a\.name|a\.id(?:\.toLowerCase\(\))?|e\.message|x\.n|r\.symbol|r\.dir|r\.status|r\.price|r\.id|r\.ts|profile \|\| 'Основной'|u \|\| 'Основной'|u|b\.name|b\.id|k|v\.name \|\| k)\s*\}/g;
const read = (p) => fs.readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');

test('охранный тест распознаёт небезопасные вставки из прежней версии кода', () => {
  const old = [
    '<td>${a.name}</td>', '<tr data-id="${a.id}">', 'Ошибка загрузки: ${e.message}', '<td>${r.symbol}</td>',
    '<b>${u || \'Основной\'}</b>', 'data-u="${u}"', 'https://smart-lab.ru/forum/${a.id}/', '${x.n} ${x.c.toFixed(2)}',
  ];
  for (const s of old) assert.ok(new RegExp(RISKY.source).test(s), 'не распознано: ' + s);
});

for (const f of ['screener.js', 'journal.js', 'ui.js']) {
  test(`${f}: нет небезопасных вставок в шаблонах`, () => {
    const hits = read(f).match(RISKY) || [];
    assert.deepEqual(hits, []);
  });
}

test('ui.js: импорт профиля не принимает служебные ключи', () => {
  assert.match(read('ui.js'), /!RESERVED\.has\(k\) && typeof v === 'string'/);
});
