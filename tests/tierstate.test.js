import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, restore, load, save, step, observe, summary, recent, historyOf, keyOf, OPTS } from '../src/engine/tierstate.js';

const T0 = Date.UTC(2026, 11, 17, 9, 0), MIN = 60e3, K = keyOf('crypto', 'X-USDT', 'mid');
const R = (tier, o = {}) => ({ tier, dir: 'long', techScore: 70, fingerprint: `${tier}|long|70|ccc|neutral|g0`, counts: { confirm: 3, against: 0 }, news: { verdict: 'neutral' }, quote: { fresh: true }, missing: ['чего-то не хватает'], why: 'почему', reasons: ['причина'], ...o });
const obs = (s, tier, t, o) => observe(s, [{ key: K, res: R(tier, o) }], T0 + t * MIN);
const kinds = (r) => r.notify.map((n) => n.kind).join(',');

test('новый актив: WATCH даёт уведомление, REJECTED не создаёт записи', () => {
  let r = obs(emptyState(), 'REJECTED', 0); assert.equal(kinds(r), ''); assert.equal(Object.keys(r.state.items).length, 0);
  r = obs(emptyState(), 'WATCH', 0); assert.equal(kinds(r), 'enter'); assert.equal(r.state.items[K].tier, 'WATCH'); assert.equal(r.state.history.length, 1);
});

test('то же состояние повторно не сообщается, TOP не дублируется', () => {
  let r = obs(emptyState(), 'TOP', 0); assert.equal(kinds(r), 'enter');
  for (const t of [5, 15, 45, 120]) { r = observe(r.state, [{ key: K, res: R('TOP') }], T0 + t * MIN); assert.equal(kinds(r), ''); }
  assert.equal(r.state.history.length, 1);
});

test('повышение сразу, по цепочке WATCH → POTENTIAL → TOP', () => {
  let r = obs(emptyState(), 'WATCH', 0); r = observe(r.state, [{ key: K, res: R('POTENTIAL') }], T0 + 5 * MIN); assert.equal(kinds(r), 'up');
  r = observe(r.state, [{ key: K, res: R('TOP') }], T0 + 10 * MIN); assert.equal(kinds(r), 'up'); assert.deepEqual(r.state.history.map((h) => h.kind), ['enter', 'up', 'up']);
  assert.equal(r.notify[0].from, 'POTENTIAL'); assert.equal(r.notify[0].tier, 'TOP');
});

test('понижение только после двух подряд худших проверок; возврат сбрасывает счётчик', () => {
  let r = obs(emptyState(), 'TOP', 0);
  r = observe(r.state, [{ key: K, res: R('POTENTIAL') }], T0 + 5 * MIN); assert.equal(kinds(r), ''); assert.equal(r.state.items[K].tier, 'TOP');
  r = observe(r.state, [{ key: K, res: R('TOP') }], T0 + 10 * MIN); assert.equal(r.state.items[K].pendingDown, null);
  r = observe(r.state, [{ key: K, res: R('POTENTIAL') }], T0 + 15 * MIN); assert.equal(kinds(r), '');
  r = observe(r.state, [{ key: K, res: R('POTENTIAL') }], T0 + 20 * MIN); assert.equal(kinds(r), 'down'); assert.equal(r.state.items[K].tier, 'POTENTIAL');
});

test('критическая новость против понижает сразу и обходит паузу обновления', () => {
  let r = obs(emptyState(), 'TOP', 0);
  r = observe(r.state, [{ key: K, res: R('WATCH', { news: { verdict: 'against' } }) }], T0 + 2 * MIN); assert.equal(kinds(r), 'down');
  let u = obs(emptyState(), 'POTENTIAL', 0);
  u = observe(u.state, [{ key: K, res: R('POTENTIAL', { news: { verdict: 'against' }, fingerprint: 'POTENTIAL|long|70|ccc|against|g0' }) }], T0 + 3 * MIN);
  assert.equal(kinds(u), 'update'); assert.match(u.notify[0].reason, /новости: нейтральны→против/);
});

test('обновление того же уровня: только при смене отпечатка и после паузы', () => {
  let r = obs(emptyState(), 'POTENTIAL', 0);
  const changed = R('POTENTIAL', { techScore: 80, fingerprint: 'POTENTIAL|long|80|ccc|neutral|g0', counts: { confirm: 5, against: 0 } });
  let a = observe(r.state, [{ key: K, res: changed }], T0 + 10 * MIN); assert.equal(kinds(a), '');
  a = observe(a.state, [{ key: K, res: changed }], T0 + 31 * MIN); assert.equal(kinds(a), 'update'); assert.match(a.notify[0].reason, /оценка 70→80/);
  a = observe(a.state, [{ key: K, res: changed }], T0 + 90 * MIN); assert.equal(kinds(a), '');
});

test('выбытие: актив пропал из просмотра, после двух просмотров ОТКЛОНЁН; повторное появление WATCH в течение часа без шума', () => {
  let r = obs(emptyState(), 'WATCH', 0);
  r = observe(r.state, [], T0 + 5 * MIN); assert.equal(kinds(r), '');
  r = observe(r.state, [], T0 + 10 * MIN); assert.equal(kinds(r), 'dropped'); assert.equal(r.state.items[K], undefined);
  let s = observe(r.state, [{ key: K, res: R('WATCH') }], T0 + 30 * MIN); assert.equal(kinds(s), ''); assert.equal(s.state.items[K].tier, 'WATCH');
  let late = observe(r.state, [{ key: K, res: R('WATCH') }], T0 + 3 * 3600e3); assert.equal(kinds(late), 'enter');
  let up = observe(r.state, [{ key: K, res: R('POTENTIAL') }], T0 + 30 * MIN); assert.equal(kinds(up), 'enter');
});

test('смена направления: отмена прежнего сигнала и новый вход', () => {
  let r = obs(emptyState(), 'TOP', 0);
  r = observe(r.state, [{ key: K, res: R('POTENTIAL', { dir: 'short', fingerprint: 'POTENTIAL|short|70|ccc|neutral|g0' }) }], T0 + 5 * MIN);
  assert.equal(kinds(r), 'cancel,enter'); assert.equal(r.state.items[K].dir, 'short'); assert.match(r.notify[0].reason, /long → short/);
});

test('нет свежей котировки: уровень не понижается и не обновляется', () => {
  let r = obs(emptyState(), 'TOP', 0);
  for (const t of [5, 10, 15]) { r = observe(r.state, [{ key: K, res: R('WATCH', { quote: { fresh: false, price: null } }) }], T0 + t * MIN); assert.equal(kinds(r), ''); assert.deepEqual(r.held, [K]); }
  assert.equal(r.state.items[K].tier, 'TOP');
});

test('ошибка загрузки данных не считается выбыванием; область просмотра ограничена scope', () => {
  let r = obs(emptyState(), 'WATCH', 0);
  for (const t of [5, 10, 15]) r = observe(r.state, [], T0 + t * MIN, { failed: new Set([K]) });
  assert.equal(r.state.items[K].tier, 'WATCH');
  for (const t of [20, 25, 30]) r = observe(r.state, [], T0 + t * MIN, { scope: (k) => k.endsWith(':long') });
  assert.equal(r.state.items[K].tier, 'WATCH');
});

test('устаревшие записи удаляются через сутки; история ограничена', () => {
  let r = obs(emptyState(), 'WATCH', 0);
  r = observe(r.state, [{ key: 'other', res: R('REJECTED') }], T0 + 25 * 3600e3, { failed: new Set([K]) });
  assert.equal(r.state.items[K], undefined); assert.equal(r.state.history.at(-1).kind, 'expired');
  const s = emptyState(); for (let i = 0; i < 700; i++) step(s, 'k' + i, R('WATCH'), T0 + i, { maxHistory: 500 });
  assert.equal(s.history.length, 500);
});

test('перезапуск: состояние из хранилища не даёт повторных сообщений; повреждённые данные дают пустое состояние', () => {
  const mem = new Map(), st = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) };
  let r = obs(emptyState(), 'TOP', 0); assert.ok(save(st, r.state));
  const again = observe(load(st), [{ key: K, res: R('TOP') }], T0 + 1 * MIN); assert.equal(kinds(again), '');
  mem.set('tiers_state', '{плохо'); assert.deepEqual(load(st), emptyState());
  assert.deepEqual(restore({ v: 2 }), emptyState());
  assert.equal(save({ setItem() { throw new Error('quota'); } }, r.state), false);
});

test('сводка и история актива для панели', () => {
  let r = observe(emptyState(), [{ key: 'a', res: R('WATCH') }, { key: 'b', res: R('POTENTIAL') }, { key: 'c', res: R('TOP') }, { key: 'd', res: R('TOP') }], T0);
  assert.deepEqual(summary(r.state).counts, { WATCH: 1, POTENTIAL: 1, TOP: 2 }); assert.equal(summary(r.state).total, 4);
  r = observe(r.state, [{ key: 'a', res: R('POTENTIAL') }], T0 + 5 * MIN, { scope: (k) => k === 'a' });
  assert.equal(recent(r.state, 1)[0].key, 'a'); assert.deepEqual(historyOf(r.state, 'a').map((h) => h.kind), ['enter', 'up']);
  assert.equal(OPTS.downConfirm, 2);
});
