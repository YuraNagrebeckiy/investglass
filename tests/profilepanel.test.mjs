import test from 'node:test';
import assert from 'node:assert/strict';
import { applyChange, applyTfs, preview, panelHtml, IND, TF_ALL } from '../src/profilepanel.js';
import { defaultProfile, profileFor, CLASSES } from '../src/engine/profile.js';
import { TOPICS } from '../src/learndata.js';

const S = (cls = 'crypto', hz = 'mid') => ({ cls, hz });

test('допустимое изменение принимается, недопустимое оставляет профиль прежним и объясняет причину', () => {
  const p = defaultProfile('crypto', 'mid');
  const a = applyChange(p, 'ind.rsi.period', '9');
  assert.equal(a.ok, true); assert.equal(a.profile.ind.rsi.period, 9);
  const b = applyChange(p, 'ind.rsi.period', '1');
  assert.equal(b.ok, false); assert.equal(b.profile.ind.rsi.period, 14); assert.match(b.msg, /от 2 до 50/);
  const c = applyChange(p, 'ind.rsi.period', '14.5');
  assert.equal(c.ok, false); assert.match(c.msg, /целое/);
  const d = applyChange(p, 'cfg.stopK', '');
  assert.equal(d.ok, false); assert.equal(d.profile.cfg.stopK, p.cfg.stopK);
});

test('порядок EMA защищён: меняется только одно поле, остальные не сбрасываются', () => {
  const p = defaultProfile('stock', 'mid');
  const bad = applyChange(p, 'ind.ema.p1', '60');
  assert.equal(bad.ok, false); assert.deepEqual([bad.profile.ind.ema.p1, bad.profile.ind.ema.p2, bad.profile.ind.ema.p3], [20, 50, 200]); assert.match(bad.msg, /короче средней/);
  const step1 = applyChange(p, 'ind.ema.p3', '400'), step2 = applyChange(step1.profile, 'ind.ema.p2', '150'), step3 = applyChange(step2.profile, 'ind.ema.p1', '60');
  assert.ok(step1.ok && step2.ok && step3.ok);
  assert.deepEqual([step3.profile.ind.ema.p1, step3.profile.ind.ema.p2, step3.profile.ind.ema.p3], [60, 150, 400]);
});

test('переключатели и выбор значений: индикатор, подход RSI, правило структуры', () => {
  const p = defaultProfile('stock', 'long');
  assert.equal(applyChange(p, 'ind.macd.on', false).profile.ind.macd.on, false);
  assert.equal(applyChange(p, 'ind.rsi.mode', 'reversion').profile.ind.rsi.mode, 'reversion');
  assert.equal(applyChange(p, 'ind.rsi.mode', 'что-то').ok, false);
  assert.equal(applyChange(p, 'ind.structure.on', 'true').profile.ind.structure.on, true);
  assert.equal(applyChange(applyChange(p, 'ind.structure.on', 'false').profile, 'ind.structure.on', 'null').profile.ind.structure.on, null);
  assert.equal(applyChange(p, 'cfg.struct.len', '7').profile.cfg.struct.len, 7);
});

test('таймфреймы: старшие идут последними, нужен хотя бы один, вес проверяется', () => {
  const p = defaultProfile('crypto', 'mid');
  const rows = TF_ALL.map(([tf]) => ({ tf, on: ['1d', '1h'].includes(tf), w: tf === '1d' ? 3 : 1 }));
  const r = applyTfs(p, rows);
  assert.ok(r.ok); assert.deepEqual(r.profile.cfg.tfs, [['1h', 1], ['1d', 3]]);
  assert.equal(applyTfs(p, rows.map((x) => ({ ...x, on: false }))).ok, false);
  assert.equal(applyTfs(p, rows.map((x) => ({ ...x, w: 0 }))).ok, false);
});

test('схема стопа и тейка считает уровни и отношение прибыли к риску, предупреждает о низком отношении', () => {
  const p = defaultProfile('stock', 'mid');
  const v = preview(p);
  assert.equal(v.stop, 96); assert.equal(v.tp, 108); assert.ok(v.pass); assert.match(v.svg, /Стоп 96/); assert.match(v.svg, /Тейк 108/);
  const low = preview(applyChange(applyChange(p, 'cfg.tpK', '1.5').profile, 'cfg.stopK', '3').profile);
  assert.equal(low.pass, false);
  assert.ok(Math.abs(preview(p).rr - (8 - 0.2) / (4 + 0.2)) < 1e-9);
});

test('экран: все классы, три горизонта, индикаторы с галочками и справкой, значения из сохранённых настроек', () => {
  const html = panelHtml(S(), {});
  for (const name of Object.values(CLASSES)) assert.ok(html.includes(name), name);
  for (const h of ['Краткосрочный', 'Среднесрочный', 'Долгосрочный']) assert.ok(html.includes(h), h);
  for (const it of IND) { assert.ok(html.includes(`data-ind="${it.k}"`), it.k); for (const t of it.topics) assert.ok(html.includes(TOPICS[t].what.slice(0, 40).replace(/&/g, '&amp;')), t); }
  assert.ok(html.includes('data-ind="risk"')); assert.ok(html.includes('data-k="ind.ema.on"')); assert.ok(!html.includes('data-k="ind.atr.on"'));
  const all = { crypto: { mid: { ind: { rsi: { period: 9 } } } } };
  assert.match(panelHtml(S(), all), /data-k="ind.rsi.period" value="9"/);
  assert.match(panelHtml(S('stock'), all), /data-k="ind.rsi.period" value="14"/);
  assert.match(panelHtml(S(), { _on: { crypto: false } }), /data-en="1"(?! checked)/);
  assert.match(panelHtml(S(), {}, new Set(['ema'])), /<details data-ind="ema" open>/);
  assert.equal(profileFor(all, 'crypto', 'mid').ind.rsi.period, 9);
});

test('текст из справочника попадает на экран без разметки: опасные символы экранируются', () => {
  const html = panelHtml(S(), { crypto: { mid: {} } });
  assert.ok(!/<script/i.test(html));
});
