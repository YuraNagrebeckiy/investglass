import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, PRESETS, HORIZONS } from '../src/engine/signal.js';
import { judge, HZ } from '../src/engine/scan.js';
import { whyHtml } from '../src/learn.js';
import { CLASSES, classOf, defaultProfile, resolveProfile, toPreset, loadOverrides, saveOverride, profileFor, diffOverride, normalizeAll, isEnabled, setEnabled } from '../src/engine/profile.js';

const rng = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
// Волнообразный рост с шумом: на таких данных часть наборов даёт зелёные сигналы и проходит отбор, часть нет.
function candles(seed, n = 320) {
  const r = rng(seed); let p = 100; const out = [];
  for (let i = 0; i < n; i++) {
    const o = p, c = p * (1 + 0.001 + 0.006 * Math.cos((i * 2 * Math.PI) / 40) + (r() - 0.5) * 0.01);
    out.push({ t: 1700000000 + i * 3600, o, h: Math.max(o, c) * (1 + r() * 0.003), l: Math.min(o, c) * (1 - r() * 0.003), c, v: 1000 + r() * 500 }); p = c;
  }
  return out;
}
const TFS = ['5m', '10m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'];
const byTf = (seed) => Object.fromEntries(TFS.map((tf) => [tf, candles(seed * 7 + tf.length)]));
const asset = (market) => ({ id: 'X', name: 'X', market, price: 0, fee: 0.001 });

test('профиль по умолчанию совпадает с прежними жёсткими значениями', () => {
  for (const hz of Object.keys(HZ)) {
    const c = defaultProfile('stock', hz).cfg;
    for (const k of ['stopK', 'tpK', 'minRR', 'minTfs']) assert.equal(c[k], HZ[hz][k], hz + ' ' + k);
    assert.deepEqual(c.main, HZ[hz].main); assert.deepEqual(c.struct, HZ[hz].struct); assert.deepEqual(c.tfs, HORIZONS[hz]);
  }
  const s = toPreset(defaultProfile('stock', 'mid')), cr = toPreset(defaultProfile('crypto', 'mid'));
  assert.deepEqual(s.emaSet, PRESETS.stocks.emaSet); assert.equal(s.rsiOver, PRESETS.stocks.rsiOver);
  assert.equal(cr.rsiOver, PRESETS.crypto.rsiOver); assert.equal(cr.rsiUnder, PRESETS.crypto.rsiUnder);
});

test('оценка и отбор с профилем по умолчанию дают тот же результат, что и без профиля', () => {
  let greens = 0, passed = 0;
  for (let seed = 1; seed <= 12; seed++) for (const market of ['crypto', 'stock']) for (const hz of ['short', 'mid', 'long']) {
    const data = byTf(seed), prof = defaultProfile(market, hz);
    for (const dir of ['long', 'short']) {
      const base = evaluate(data, dir, hz, market === 'crypto' ? PRESETS.crypto : PRESETS.stocks);
      assert.deepEqual(evaluate(data, dir, hz, toPreset(prof)), base);
      if (base.overall === 'green') greens++;
    }
    const a = asset(market);
    assert.deepEqual(judge(a, data, hz, { structure: true }), judge(a, data, hz, { structure: true, profile: prof }));
    const j = judge(a, data, hz, {});
    assert.deepEqual(j, judge(a, data, hz, { profile: prof }));
    if (j) passed++;
  }
  assert.ok(greens >= 3 && passed >= 3, 'в тесте должны быть и зелёные сигналы, и прошедшие отбор: ' + greens + ', ' + passed);
});

test('выключенный индикатор не участвует в оценке', () => {
  const data = byTf(3), full = defaultProfile('stock', 'mid');
  const off = resolveProfile('stock', 'mid', { ind: { rsi: { on: false } } });
  const ev = evaluate(data, 'long', 'mid', toPreset(off));
  assert.deepEqual(Object.keys(ev.indicators).sort(), ['ema', 'macd']);
  assert.equal(evaluate(data, 'long', 'mid', toPreset(full)).indicators.rsi !== undefined, true);
  const none = resolveProfile('stock', 'mid', { ind: { rsi: { on: false }, ema: { on: false }, macd: { on: false } } });
  const ev0 = evaluate(data, 'long', 'mid', toPreset(none));
  assert.equal(ev0.overall, 'red'); assert.match(ev0.reason, /индикатор/);
});

test('параметры индикаторов меняют результат и доходят до расчёта', () => {
  const data = byTf(5);
  const a = evaluate(data, 'long', 'mid', toPreset(defaultProfile('stock', 'mid')));
  const p = resolveProfile('stock', 'mid', { ind: { rsi: { period: 5 }, macd: { fast: 5, slow: 13, sig: 4 }, atr: { period: 5 } } });
  const b = evaluate(data, 'long', 'mid', toPreset(p));
  assert.notEqual(a.atr, b.atr);
  assert.notEqual(a.detail['1d'].rsiValue, b.detail['1d'].rsiValue);
});

test('свои таймфреймы и веса, стоп и тейк из профиля попадают в результат сканера', () => {
  const a = asset('stock'), p = resolveProfile('stock', 'mid', { cfg: { stopK: 1, tpK: 6, minRR: 1, tfs: [['1h', 1], ['1d', 1]] } });
  assert.deepEqual(p.cfg.tfs, [['1h', 1], ['1d', 1]]);
  let found = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = judge(a, byTf(seed), 'mid', { profile: p });
    if (!r) continue;
    found++;
    assert.equal(Math.round(((r.price - r.stop) / r.atr) * 100) / 100, 1);
    assert.equal(Math.round(((r.tp - r.price) / r.atr) * 100) / 100, 6);
    assert.ok(r.tfs.every((t) => ['1h', '1d'].includes(t)));
  }
  assert.ok(found >= 1, 'хотя бы один набор должен пройти отбор');
});

test('плохие значения заменяются значениями по умолчанию, лишнее отбрасывается', () => {
  const d = defaultProfile('crypto', 'long');
  const p = resolveProfile('crypto', 'long', { ind: { rsi: { period: 'abc', over: 10, under: 99 }, ema: { p1: 50, p2: 20, p3: 100 }, macd: { fast: 30, slow: 10 }, hack: { on: true } }, cfg: { stopK: -3, minTfs: 2.4, evil: 1 }, zzz: 1 });
  assert.equal(p.ind.rsi.period, d.ind.rsi.period); assert.equal(p.ind.rsi.over, d.ind.rsi.over); assert.equal(p.ind.rsi.under, d.ind.rsi.under);
  assert.deepEqual([p.ind.ema.p1, p.ind.ema.p2, p.ind.ema.p3], [d.ind.ema.p1, d.ind.ema.p2, d.ind.ema.p3]);
  assert.equal(p.ind.macd.fast, d.ind.macd.fast); assert.equal(p.cfg.stopK, d.cfg.stopK); assert.equal(p.cfg.minTfs, 2);
  assert.equal(p.ind.hack, undefined); assert.equal(p.cfg.evil, undefined);
  assert.deepEqual(resolveProfile('crypto', 'long', 'мусор'), d);
});

test('классы активов: у каждого свой профиль, неизвестный рынок считается акциями', () => {
  assert.deepEqual(Object.keys(CLASSES), ['crypto', 'stock', 'fund', 'metal', 'fx', 'bond']);
  assert.equal(classOf('crypto'), 'crypto'); assert.equal(classOf('stocks'), 'stock'); assert.equal(classOf('forex'), 'fx'); assert.equal(classOf('что-то'), 'stock');
  const store = new Map(), ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
  saveOverride(ls, 'crypto', 'mid', { ind: { rsi: { period: 9 } } });
  saveOverride(ls, 'fund', 'mid', { cfg: { stopK: 2.5 } });
  const all = loadOverrides(ls);
  assert.equal(profileFor(all, 'crypto', 'mid').ind.rsi.period, 9);
  assert.equal(profileFor(all, 'stock', 'mid').ind.rsi.period, 14);
  assert.equal(profileFor(all, 'fund', 'mid').cfg.stopK, 2.5);
  assert.equal(profileFor(all, 'crypto', 'short').ind.rsi.period, 14);
  saveOverride(ls, 'crypto', 'mid', null);
  assert.equal(profileFor(loadOverrides(ls), 'crypto', 'mid').ind.rsi.period, 14);
  assert.deepEqual(loadOverrides({ getItem: () => '{сломано' }), {});
});

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; };

test('в хранилище попадают только отличия от стандарта, пустое переопределение не остаётся', () => {
  const d = defaultProfile('stock', 'mid');
  assert.equal(diffOverride('stock', 'mid', d), null);
  const p = resolveProfile('stock', 'mid', { ind: { rsi: { period: 9 }, ema: { on: false } }, cfg: { tpK: 5, struct: { len: 7 }, tfs: [['1h', 1], ['1d', 3]] } });
  assert.deepEqual(diffOverride('stock', 'mid', p), { ind: { rsi: { period: 9 }, ema: { on: false } }, cfg: { tpK: 5, tfs: [['1h', 1], ['1d', 3]], struct: { len: 7 } } });
  assert.deepEqual(resolveProfile('stock', 'mid', diffOverride('stock', 'mid', p)), p);
  const ls = mem();
  saveOverride(ls, 'stock', 'mid', { cfg: { stopK: 3 } });
  saveOverride(ls, 'stock', 'mid', null);
  assert.deepEqual(loadOverrides(ls), {});
});

test('классы включаются и выключаются отдельно, по умолчанию участвуют все, кроме облигаций', () => {
  const ls = mem();
  for (const c of ['crypto', 'stock', 'fund', 'metal', 'fx']) assert.equal(isEnabled(loadOverrides(ls), c), true, c);
  assert.equal(isEnabled(loadOverrides(ls), 'bond'), false);
  setEnabled(ls, 'crypto', false); setEnabled(ls, 'bond', true);
  const all = loadOverrides(ls);
  assert.equal(isEnabled(all, 'crypto'), false); assert.equal(isEnabled(all, 'bond'), true); assert.equal(isEnabled(all, 'stock'), true);
  saveOverride(ls, 'crypto', 'mid', { cfg: { stopK: 3 } });
  assert.equal(isEnabled(loadOverrides(ls), 'crypto'), false);
});

test('загрузка настроек из файла: лишнее и неверное отбрасывается', () => {
  const clean = normalizeAll({ crypto: { mid: { ind: { rsi: { period: 9, over: 5 } }, cfg: { stopK: 99, tpK: 5 } }, weird: { a: 1 } }, ghost: { mid: { cfg: { stopK: 2 } } }, _on: { crypto: false, fx: 'да' }, junk: 1 });
  assert.deepEqual(clean, { crypto: { mid: { ind: { rsi: { period: 9 } }, cfg: { tpK: 5 } } }, _on: { crypto: false } });
  assert.deepEqual(normalizeAll(null), {}); assert.deepEqual(normalizeAll('x'), {});
});

test('результат отбора несёт реальные стоп, тейк и порог из профиля', () => {
  const a = asset('crypto'), p = resolveProfile('crypto', 'mid', { cfg: { stopK: 1.2, tpK: 5, minRR: 1 } });
  let n = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = judge(a, byTf(seed), 'mid', { profile: p });
    if (!r) continue;
    n++;
    assert.equal(r.cfg.stopK, 1.2); assert.equal(r.cfg.tpK, 5); assert.equal(r.cfg.minRR, 1);
  }
  assert.ok(n >= 1);
  const d = judge(a, byTf(1), 'mid', {}) || judge(asset('stock'), byTf(2), 'mid', {});
  if (d) assert.equal(d.cfg.stopK, HZ.mid.stopK);
});

test('разбор актива в карточке показывает стоп и тейк из настроек, а не стандартные', () => {
  const a = asset('crypto'), p = resolveProfile('crypto', 'mid', { cfg: { stopK: 1.2, tpK: 5, minRR: 1 } });
  let r = null;
  for (let seed = 1; seed <= 12 && !r; seed++) r = judge(a, byTf(seed), 'mid', { profile: p });
  assert.ok(r);
  const html = whyHtml(r);
  assert.ok(html.includes('Стоп 1.2×ATR')); assert.ok(html.includes('цель 5×ATR')); assert.ok(html.includes('при пороге 1.'));
  const plain = whyHtml({ ...r, cfg: undefined });
  assert.ok(plain.includes('Стоп 2×ATR'));
});
