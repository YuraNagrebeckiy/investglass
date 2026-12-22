import test from 'node:test';
import assert from 'node:assert/strict';
import { feed, mergeObs, rowsOf, countsOf, keyOf } from '../src/engine/autowatch.js';

const run = (lines, st = {}) => { const out = []; lines.forEach((l, i) => out.push(...feed(st, l, 1000 + i))); return out; };

test('отказ по условиям входа попадает в наблюдения с причиной и горизонтом', () => {
  const o = run(['Проверяю 1 из 5: NEAR, mid.', 'Анализирую NEAR: пересчитываю индикаторы и сигнал…', 'Сверяю NEAR: проверяю цену и условия входа…', 'NEAR: вход отклонён — сигнал обычный, а включён режим «только сильные».']);
  assert.equal(o.length, 1); assert.deepEqual([o[0].name, o[0].hz, o[0].kind], ['NEAR', 'mid', 'reject']); assert.match(o[0].text, /только сильные/);
});
test('вход: запись «вошла»; название с запятой разбирается по последней запятой', () => {
  const o = run(['Проверяю 2 из 5: ВТБ, обычка, long.', 'Анализирую ВТБ, обычка: пересчитываю индикаторы и сигнал…', 'ВТБ, обычка: виртуальная позиция открыта (Short).']);
  assert.equal(o.length, 1); assert.equal(o[0].kind, 'open'); assert.equal(o[0].hz, 'long');
});
test('кандидат без анализа и кандидат без открытия получают причину при смене или конце прохода', () => {
  const st = {}, a = run(['Проверяю 1 из 2: AAA, mid.', 'Проверяю 2 из 2: BBB, mid.'], st);
  assert.deepEqual(a.map((x) => [x.name, x.kind]), [['AAA', 'skip']]);
  const b = run(['Анализирую BBB: пересчитываю индикаторы и сигнал…', 'Проход завершён: проверено 2, входов 0, событий выхода 0, ошибок 0.'], st);
  assert.deepEqual(b.map((x) => [x.name, x.kind]), [['BBB', 'limit']]);
});
test('посторонние сообщения игнорируются, отказ без известного горизонта не записывается в словарь', () => {
  assert.equal(run(['Выполняется анализ…', 'Загружаю свечи X — таймфрейм 1h…']).length, 0);
  const o = feed({}, 'ZZZ: вход отклонён — причина.', 5); assert.equal(o[0].hz, null);
  assert.deepEqual(mergeObs({}, o), {});
});
test('словарь наблюдений: новое заменяет старое, размер ограничен', () => {
  let m = mergeObs({}, [{ name: 'A', hz: 'mid', at: 1, kind: 'reject', text: 'x' }]);
  m = mergeObs(m, [{ name: 'A', hz: 'mid', at: 2, kind: 'open', text: 'y' }]); assert.equal(m['A|mid'].kind, 'open');
  const many = Array.from({ length: 200 }, (_, i) => ({ name: 'N' + i, hz: 'mid', at: i, kind: 'reject', text: '' }));
  assert.equal(Object.keys(mergeObs({}, many)).length, 150);
});
test('строки: позиция важнее всего, затем самое свежее из наблюдения и журнала, иначе ждёт проверки', () => {
  const cands = [{ market: 'crypto', id: 'NEAR-USDT', name: 'NEAR', hz: 'mid', dir: 'long' }, { market: 'stock', id: 'SBER', name: 'SBER', hz: 'mid', dir: 'long' }, { market: 'stock', id: 'GAZP', name: 'GAZP', hz: 'mid', dir: 'short' }, { market: 'stock', id: 'LKOH', name: 'LKOH', hz: 'long', dir: 'long' }];
  const obs = { [keyOf(cands[0])]: { at: 5000, kind: 'reject', text: 'новая причина' } };
  const decisions = [{ key: 'crypto:NEAR-USDT:mid', kind: 'skip:not_strong', at: 1000, text: 'старая причина' }, { key: 'stock:GAZP:mid', kind: 'skip:bad_quality', at: 3000, text: 'данных недостаточно' }];
  const positions = [{ symbol: 'SBER', hz: 'mid', status: 'open', dir: 'long', entry: 300, openedAt: 9 }];
  const rows = rowsOf({ cands, obs, positions, decisions, scanAt: 0 });
  assert.deepEqual(rows.map((r) => r.status), ['reject', 'open', 'reject', 'wait']);
  assert.equal(rows[0].text, 'новая причина'); assert.equal(rows[2].text, 'данных недостаточно');
  assert.deepEqual(countsOf(rows), { reject: 2, open: 1, wait: 1 });
});
test('закрытая после просмотра сделка показывается итогом, старая закрытая не мешает', () => {
  const c = [{ market: 'stock', id: 'SBER', name: 'SBER', hz: 'mid', dir: 'long' }];
  const pos = [{ symbol: 'SBER', hz: 'mid', status: 'closed', exitT: 100, net: 12.345, exitReason: 'tp' }];
  assert.equal(rowsOf({ cands: c, positions: pos, scanAt: 50000 })[0].status, 'closed');
  assert.equal(rowsOf({ cands: c, positions: pos, scanAt: 500000 })[0].status, 'wait');
});
