import test from 'node:test';
import assert from 'node:assert/strict';
import { dealMessage, keyParts } from '../src/engine/tgdeal.js';

const base = '🟢 Автоторговля: вход\nFET-USDT Short: в сделку 100 по 0,08039 (виртуально)\nВиртуальная сделка, деньги не настоящие.\n16.12, 13:00';
const p = { id: 'crypto:FET-USDT:mid:short:1700', dir: 'short', entry: 0.08039, stop0: 0.0842, tp0: 0.0731, analysis: { ctx: { score: 82 } }, status: 'open' };

test('вход: тикер с хештегом, горизонт, план, оценка и подпись про графики', () => {
  const m = dealMessage('entry', p, { base, tfs: '1d старший · 4h основной' });
  assert.match(m, /FET-USDT \(#FET\) · SHORT · среднесрок/); assert.match(m, /Вход 0\.08039 · стоп 0\.08420 · цель 0\.07310/); assert.match(m, /Оценка при входе 82 из 100 \(хороший\)/);
  assert.match(m, /Графики: 1d старший · 4h основной/); assert.match(m, /Виртуальная сделка/); assert.ok(m.length <= 1000);
  assert.deepEqual(keyParts(p), { market: 'crypto', id: 'FET-USDT', hz: 'mid' });
});

test('выход: цена, итог в валюте и R; без графика причина в тексте', () => {
  const q = { ...p, status: 'closed', exit: 0.0731, net: 12.5, pnlR: 1.8 };
  const m = dealMessage('exit', q, { base: base.replace('вход', 'выход'), why: 'нет свечей' });
  assert.match(m, /Выход 0\.07310 · итог \+12\.50 USDT \(\+1\.80 R\)/); assert.match(m, /График не отправлен: нет свечей/);
});
