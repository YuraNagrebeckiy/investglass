import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPICS, ORDER, lightNote } from '../src/learndata.js';
import { topicHtml, panelHtml, whyHtml } from '../src/learn.js';

test('справка: у каждого индикатора есть все пять разделов, порядок содержит только существующие темы', () => {
  for (const k of ORDER) {
    const t = TOPICS[k];
    assert.ok(t, k);
    for (const f of ['title', 'short', 'what', 'read', 'use', 'trap', 'cfg']) assert.ok(typeof t[f] === 'string' && t[f].length > (f === 'short' || f === 'title' ? 2 : 20), k + '.' + f);
  }
  assert.ok(['ema', 'macd', 'rsi', 'atr', 'volume', 'swing', 'bos', 'ob', 'fvg', 'rr', 'hz'].every((k) => ORDER.includes(k)));
  assert.match(topicHtml('ob'), /Как пользоваться/);
  assert.match(panelHtml(), /Как читать индикаторы/);
});

test('разбор актива объясняет каждое условие и экранирует имена', () => {
  const r = {
    name: '<b>X</b>', id: 'X', market: 'stock', dir: 'long', horizon: 'mid', price: 100, stop: 96, tp: 108, atrPct: 2, consensus: 0.9, rr: 1.9, volRatio: 1.4, mainTf: '1h',
    detail: { '1h': { macd: 'green', ema: 'green', rsi: 'yellow', rsiValue: 67 }, '1d': { macd: 'green', ema: 'green', rsi: 'green', rsiValue: 55 } },
    structure: { ok: true, len: 5, last: { type: 'CHOCH', dir: 1, age: 3 }, support: 95, quality: 'pullback' },
  };
  const h = whyHtml(r);
  assert.ok(!h.includes('<b>X</b>'));
  for (const w of ['Почему актив прошёл проверки', '1h', '1d', 'Размах цены', 'Объём', 'CHoCH', 'на откате', 'Прибыль к риску']) assert.ok(h.includes(w), w);
  assert.match(lightNote('rsi', 'yellow', 67, 'long'), /RSI 67/);
  const none = whyHtml({ ...r, structure: { ok: null, note: 'Свечей мало для построения структуры.' } });
  assert.match(none, /Правило не применялось/);
  assert.ok(!whyHtml({ ...r, volRatio: null }).includes('undefined'));
});
