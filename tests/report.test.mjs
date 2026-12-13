import test from 'node:test';
import assert from 'node:assert/strict';
import { hashOf, setupFromResult, outcomeOf, rowOf, toCsv, ROW_KEYS, groupReport, exportJson } from '../src/engine/report.js';
import { defaultProfile, resolveProfile } from '../src/engine/profile.js';

const res = (o = {}) => ({ id: 'BTC-USDT', market: 'crypto', horizon: 'mid', dir: 'long', mainTf: '1h', tfs: ['1h', '1d'], consensus: 0.9, volRatio: 1.2, atrPct: 1.5, cfg: { stopK: 2, tpK: 4, minRR: 1.5, minTfs: 2 }, structure: { ok: true, quality: 'pullback', last: { type: 'BOS', dir: 1, age: 2 }, support: 99 }, ...o });
const rec = (o = {}) => ({ id: 1, ts: '2026-12-01T10:00:00.000Z', status: 'open', market: 'crypto', symbol: 'BTC-USDT', dir: 'long', price: 100, stop: 96, tp: 108, qty: 1, horizon: 'mid', lights: { macd: 'green', ema: 'green', rsi: 'yellow' }, ...o });
const closed = (o) => { const r = rec(o); const out = outcomeOf(r, o.exit ?? 108, Date.parse('2026-12-01T22:00:00.000Z'), o.note, o.extra); return { ...r, status: 'closed', exit: o.exit ?? 108, pnlR: out.pnlR, pnlPct: out.pnlPct, outcome: out }; };

test('отпечаток настроек устойчив: одинаковые настройки дают один код, изменение меняет его', () => {
  const a = defaultProfile('crypto', 'mid'), b = defaultProfile('crypto', 'mid'), c = resolveProfile('crypto', 'mid', { cfg: { stopK: 3 } });
  assert.equal(hashOf(a), hashOf(b)); assert.notEqual(hashOf(a), hashOf(c)); assert.match(hashOf(a), /^[0-9a-f]{8}$/);
});

test('снимок настроек при входе: класс, горизонт, параметры, структура, флаг своих настроек', () => {
  const p = resolveProfile('crypto', 'mid', { cfg: { stopK: 3, tpK: 6 } });
  const s = setupFromResult(res({ cfg: { stopK: 3, tpK: 6, minRR: 1.5, minTfs: 2 } }), p, true);
  assert.equal(s.cls, 'crypto'); assert.equal(s.horizon, 'mid'); assert.equal(s.custom, true); assert.equal(s.profile.cfg.stopK, 3);
  assert.equal(s.profile.ind.ema.p1, 20); assert.deepEqual(s.scan, { stopK: 3, tpK: 6, minRR: 1.5, minTfs: 2 }); assert.equal(s.changedSinceScan, false);
  assert.deepEqual(s.structure.last, { type: 'BOS', dir: 1, age: 2 }); assert.equal(s.structure.quality, 'pullback');
  const moved = setupFromResult(res(), p, true);
  assert.equal(moved.changedSinceScan, true);
  assert.equal(setupFromResult(res(), null, false).profile, null);
});

test('итог сделки: вид закрытия, длительность, результат в R, ход цены', () => {
  const r = rec({ stop0: 96, tp0: 108 });
  const t = outcomeOf(r, 108, Date.parse('2026-12-01T22:00:00.000Z'), 'Автоматически закрыто по тейку', { mfe: 0.09, mae: -0.01 });
  assert.equal(t.kind, 'tp'); assert.equal(t.durationH, 12); assert.equal(t.pnlR, 2); assert.ok(Math.abs(t.pnlPct - 8) < 1e-9); assert.ok(Math.abs(t.mfeR - 2.25) < 1e-9); assert.ok(Math.abs(t.maeR + 0.25) < 1e-9);
  assert.equal(outcomeOf(r, 96, Date.parse('2026-12-01T11:00:00.000Z'), 'Автоматически закрыто по стопу').kind, 'stop');
  const m = outcomeOf(rec({ dir: 'short', stop: 104, tp: 92 }), 94, Date.parse('2026-12-02T10:00:00.000Z'), 'вышел сам');
  assert.equal(m.kind, 'manual'); assert.equal(m.pnlR, 1.5); assert.equal(m.mfePct, null);
  const moved = outcomeOf(rec({ stop: 100, stop0: 96, moves: [{}, {}] }), 104, Date.parse('2026-12-01T12:00:00.000Z'), '');
  assert.equal(moved.pnlR, 1); assert.equal(moved.moves, 2);
});

test('строка таблицы и CSV: старые колонки на месте, новые заполнены, особые символы экранируются', () => {
  const setup = setupFromResult(res(), defaultProfile('crypto', 'mid'), false);
  const r = { ...closed({ exit: 108, note: 'Автоматически закрыто по тейку', extra: { mfe: 0.09, mae: -0.01 } }), setup };
  const row = rowOf(r, () => ({ net: 7.6, cur: 'USDT' }));
  assert.equal(row.cls, 'crypto'); assert.equal(row.horizon, 'mid'); assert.equal(row.stopK, 2); assert.equal(row.custom, 0); assert.equal(row.exitKind, 'tp'); assert.equal(row.emaP, '20/50/200'); assert.equal(row.net, 7.6);
  assert.deepEqual(ROW_KEYS.slice(0, 16), ['ts', 'market', 'symbol', 'dir', 'price', 'stop', 'tp', 'qty', 'consensus', 'macd', 'ema', 'rsi', 'status', 'exit', 'pnlR', 'pnlPct']);
  const old = rowOf(rec(), null);
  assert.equal(old.cls, 'crypto'); assert.equal(old.hash, ''); assert.equal(old.exitKind, '');
  const csv = toCsv([{ ...row, symbol: 'A;"B"' }]).split('\n');
  assert.equal(csv.length, 2); assert.ok(csv[1].includes('"A;""B"""')); assert.equal(csv[0].split(';').length, ROW_KEYS.length);
});

test('сводка по настройкам: группы по классу, горизонту и набору, доля прибыльных, средний R, надёжность выборки', () => {
  const sA = setupFromResult(res(), defaultProfile('crypto', 'mid'), false);
  const pB = resolveProfile('crypto', 'mid', { cfg: { stopK: 3, tpK: 6 } }), sB = setupFromResult(res({ cfg: { stopK: 3, tpK: 6, minRR: 1.5, minTfs: 2 } }), pB, true);
  const recs = [];
  for (let i = 0; i < 10; i++) recs.push({ ...closed({ exit: i < 6 ? 108 : 96, note: i < 6 ? 'Автоматически закрыто по тейку' : 'Автоматически закрыто по стопу' }), setup: sA });
  recs.push({ ...closed({ exit: 108, note: 'Автоматически закрыто по тейку' }), setup: sB }, rec({ status: 'open' }), { ...closed({ exit: 104 }), market: 'stocks', horizon: 'long' });
  const g = groupReport(recs);
  assert.equal(g.length, 3);
  const a = g.find((x) => x.hash === sA.hash);
  assert.equal(a.n, 10); assert.equal(a.wins, 6); assert.equal(a.winRate, 0.6); assert.ok(Math.abs(a.avgR - (6 * 2 - 4) / 10) < 1e-9); assert.equal(a.tp, 6); assert.equal(a.stop, 4); assert.equal(a.reliable, true); assert.equal(a.avgDurationH, 12);
  const b = g.find((x) => x.hash === sB.hash); assert.equal(b.n, 1); assert.equal(b.reliable, false); assert.match(b.label, /свои/);
  const none = g.find((x) => x.hash === 'none'); assert.equal(none.cls, 'stock'); assert.equal(none.horizon, 'long'); assert.match(none.label, /нет данных/);
  assert.equal(g[0].n, 10);
});

test('выгрузка JSON содержит записи, настройки и дату', () => {
  const j = JSON.parse(exportJson([rec()], { crypto: { mid: { cfg: { stopK: 3 } } } }, new Date('2026-12-13T10:00:00Z')));
  assert.equal(j.kind, 'journal'); assert.equal(j.records.length, 1); assert.equal(j.profiles.crypto.mid.cfg.stopK, 3); assert.equal(j.saved, '2026-12-13T10:00:00.000Z');
});
