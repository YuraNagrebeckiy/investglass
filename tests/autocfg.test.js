import test from 'node:test';
import assert from 'node:assert/strict';
import { CFG_DEFAULT, loadCfg, saveCfg, validateCfg, toEngineCfg, applyBudget } from '../src/engine/autocfg.js';
import { createStore, memoryBackend } from '../src/store/simstore.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; };
const good = () => ({ ...CFG_DEFAULT, crypto: { on: true, budget: 1000, min: 50, max: 300, risk: 1, maxOpen: 5, lev: 1 }, moex: { ...CFG_DEFAULT.moex } });

test('настройки сохраняются и дополняются значениями по умолчанию', () => {
  const s = mem();
  assert.deepEqual(loadCfg(s), CFG_DEFAULT);
  saveCfg(s, { crypto: { on: true, budget: 500 } });
  const c = loadCfg(s);
  assert.equal(c.crypto.budget, 500); assert.equal(c.crypto.risk, 1); assert.equal(c.moex.on, false); assert.equal(c.allowShort, true);
  s.setItem('ig_autotrade_cfg_v1', '{плохой json');
  assert.deepEqual(loadCfg(s), CFG_DEFAULT);
});
test('проверка настроек', () => {
  assert.ok(validateCfg(good()).ok);
  assert.equal(validateCfg(CFG_DEFAULT).ok, false);
  const c = good(); c.crypto.min = 400;
  assert.ok(validateCfg(c).errors.some((e) => /минимум входа больше максимума/.test(e)));
  const d = good(); d.crypto.min = 2000; d.crypto.max = 0;
  assert.ok(validateCfg(d).errors.some((e) => /больше выделенной суммы/.test(e)));
  const e = good(); e.crypto.risk = 0; e.allowLong = false; e.allowShort = false;
  assert.equal(validateCfg(e).errors.length, 2);
  const f = good(); f.moex = { on: true, budget: 0, min: 0, max: 0, risk: 1, maxOpen: 5 };
  assert.ok(validateCfg(f).errors.some((x) => /Мосбиржа: укажите выделенную сумму/.test(x)));
});
test('настройки для движка', () => {
  const e = toEngineCfg(good(), 'crypto', 0.001);
  assert.equal(e.minNotional, 50); assert.equal(e.maxNotional, 300); assert.equal(e.riskPct, 1); assert.equal(e.feeRate, 0.001); assert.equal(e.allowShort, true);
});
test('выделенная сумма: создание, пополнение, нельзя ниже вложенного', async () => {
  const st = createStore(memoryBackend());
  const a = await applyBudget(st, 1000, 'USDT');
  assert.equal(a.cash, 1000); assert.equal(a.currency, 'USDT');
  const b = await applyBudget(st, 1500, 'USDT');
  assert.equal(b.budget, 1500); assert.equal(b.cash, 1500);
  await st.backend.batch([{ op: 'put', store: 'accounts', value: { ...b, cash: 200 } }]);
  await assert.rejects(() => applyBudget(st, 1000, 'USDT'), /ниже уже вложенной/);
  const c = await applyBudget(st, 1400, 'USDT');
  assert.equal(c.cash, 100);
});
