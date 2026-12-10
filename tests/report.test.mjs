import test from 'node:test';
import assert from 'node:assert/strict';
import { mask, storageSummary, selfChecks, formatReport } from '../src/report.js';

test('mask прячет длинные токены и обрезает текст', () => {
  assert.equal(mask('token=' + 'a'.repeat(40) + ' ok'), 'token=[скрыто] ok');
  assert.equal(mask('x'.repeat(1000)).length <= 400, true);
});

test('storageSummary: значения не попадают в отчёт, секретные ключи помечены', () => {
  const data = { cloud_tok: 'SECRET-VALUE-123', ig_journal: '[{"a":1}]', ig_favs: '[]' };
  const st = { get length() { return Object.keys(data).length; }, key: (i) => Object.keys(data)[i], getItem: (k) => data[k] ?? null };
  const s = storageSummary(st);
  assert.equal(s.count, 3);
  assert.ok(s.top.some((x) => x.startsWith('cloud_tok (значение скрыто)')));
  assert.ok(!JSON.stringify(s).includes('SECRET-VALUE'));
});

test('selfChecks: все проверки версии кода проходят', () => {
  for (const [n, ok, det] of selfChecks()) assert.equal(ok, true, `${n}: ${det}`);
});

test('formatReport: содержит все разделы и не падает на пустых данных', () => {
  const d = { when: Date.now(), page: 'https://x.example/app/', ua: 'UA', lang: 'ru', tz: 'Europe/Kyiv', screen: '1x1', conn: '4g', online: true, checks: selfChecks(), proxy: 'не задан', sources: [{ n: 'A', ok: false, status: 0, ms: 5, err: 'нет ответа за 8 с' }], net: { via: 'напрямую', bad: [], dead: [], fails: {} }, copies: [{ k: 'crypto', ok: true, updated: '2026-12-09T21:00:00Z', items: 24, candles: 56 }], status: { updated: '2026-12-09T21:03:54Z', log: ['ok'] }, storage: { count: 1, total: 5, top: ['ig_x: 5'] }, journal: { total: 0, closed: 0, last: [] }, errors: [] };
  const t = formatReport(d);
  for (const s of ['ОТЧЁТ INVESTGLASS', 'ПРОВЕРКА ВЕРСИИ КОДА', 'ИСТОЧНИКИ', 'КОПИИ ДАННЫХ', 'ХРАНИЛИЩЕ', 'ЖУРНАЛ', 'ОШИБКИ']) assert.ok(t.includes(s), s);
});
