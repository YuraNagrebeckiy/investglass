import assert from 'node:assert/strict';
import { hzHtml, explainHtml, VLAB } from '../src/horizonview.js';
import { createFeed } from '../src/feed.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function series(n, step, endT, seed, drift = 0.0004) { const R = rng(seed), cs = []; let p = 100; for (let i = 0; i < n; i++) { const o = p, c = o * (1 + drift + (R() - 0.5) * 0.03); cs.push({ t: endT - (n - i) * step, o, h: Math.max(o, c) * 1.004, l: Math.min(o, c) * 0.996, c, v: 1000 + R() * 500, closed: true }); p = c; } return cs; }
const NOW = Date.UTC(2026, 11, 14, 12), S = NOW / 1000, STEP = { '10m': 600, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2678400 };
const mk = (drifts, drop = []) => createFeed({ now: () => NOW, fee: async () => 0.001, flags: async () => ({ okxCopy: true }), load: async (c, id, tf) => { if (drop.includes(tf)) throw new Error('нет связи'); return { candles: series(320, STEP[tf], S, 5 + tf.length, drifts[tf] ?? 0.0004) }; } });

const a = await mk({}).analyze({ market: 'crypto', id: 'BTC-USDT', name: 'BTC' });
let h = hzHtml(a, { hz: 'mid', ex: null });
assert.ok(!/NaN|undefined|Infinity|\[object/.test(h), (h.match(/.{30}(NaN|undefined|Infinity|\[object).{30}/) || [''])[0]);
for (const w of ['Краткосрочно', 'Среднесрочно', 'Долгосрочно', 'Сила сигнала', 'Качество данных', 'не вероятность', 'сохранённой копии']) assert.ok(h.includes(w), w);
assert.equal((h.match(/data-hz=/g) || []).length, 3); assert.ok((h.match(/data-ex=/g) || []).length >= 5);

// пояснение по каждому показателю
for (const k of ['ema', 'macd', 'rsi', 'atr', 'volume']) {
  const ex = explainHtml(a, 'mid', k);
  assert.ok(ex.includes('Что это') && ex.includes('Как считается') && ex.includes('Таймфрейм') && ex.includes('Значение сейчас') && ex.includes('Что это значит') && ex.includes('Влияние'), k);
  assert.ok(!/NaN|undefined/.test(ex), k);
}
assert.ok(hzHtml(a, { hz: 'long', ex: 'long:rsi' }).includes('hzEx'));

// горизонты с разными данными: расхождение описывается, а не прячется
const bad = await mk({}, ['1d']).analyze({ market: 'crypto', id: 'X' });
const hb = hzHtml(bad, { hz: 'mid', ex: null });
assert.ok(hb.includes('недостаточно') && hb.includes('Не загрузилось') && hb.includes('NO TRADE')); assert.ok(!/NaN|undefined/.test(hb));
// облигации
const bond = await mk({}).analyze({ market: 'bond', id: 'OFZ' }); assert.ok(hzHtml(bond).includes('не поддерживается'));
// все статусы названы
for (const v of ['STRONG_LONG', 'LONG', 'WAIT', 'SHORT', 'STRONG_SHORT', 'NO_TRADE']) assert.ok(VLAB[v]);
console.log('horizonview OK');
