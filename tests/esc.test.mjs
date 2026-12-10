import test from 'node:test';
import assert from 'node:assert/strict';
import { esc } from '../src/util/esc.js';

test('esc экранирует спецсимволы HTML и кавычки', () => {
  assert.equal(esc('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(esc('"a" & \'b\''), '&quot;a&quot; &amp; &#39;b&#39;');
});
test('esc безопасно обрабатывает null, undefined и числа', () => {
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(0), '0');
  assert.equal(esc(12.5), '12.5');
});
test('значение из атрибута не может закрыть кавычку', () => {
  const html = `<tr data-id="${esc('x" onclick="alert(1)')}">`;
  assert.ok(!html.includes('" onclick'));
});
