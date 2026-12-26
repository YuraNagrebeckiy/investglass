import assert from 'node:assert/strict';
import test from 'node:test';
import { deepenTrack, clearDeepCache } from '../src/engine/deephistory.js';

const H = 3600, T0 = 1_000_000;
const mk = (a, b) => { const o = []; for (let t = a; t <= b; t += H) o.push({ t, o: 1, h: 1, l: 1, c: 1 }); return o; };
const p = (o = {}) => ({ id: 'crypto:X-USDT:long:1', tf: '1h', market: 'crypto', symbol: 'X-USDT', openedAt: T0 + 10 * H, ...o });
const pager = (all) => { const w = { calls: 0 }; return { w, f: async (_p, before) => { w.calls += 1; return all.filter((c) => c.t < before).slice(-100); } }; };

test('окно не доходит до входа: свечи подгружаются назад страницами до момента входа', async () => {
  clearDeepCache();
  const all = mk(T0, T0 + 500 * H), recent = all.slice(-300), { w, f } = pager(all);
  const out = await deepenTrack(p({ openedAt: T0 + 100 * H }), recent, f);
  assert.equal(out[0].t <= T0 + 100 * H, true); assert.equal(out[out.length - 1].t, T0 + 500 * H);
  for (let i = 1; i < out.length; i++) assert.ok(out[i].t > out[i - 1].t);
  assert.ok(w.calls >= 1 && w.calls <= 3);
});
test('вход внутри окна или нет openedAt: ничего не запрашивается', async () => {
  clearDeepCache();
  const all = mk(T0, T0 + 500 * H), recent = all.slice(-300), { w, f } = pager(all);
  assert.equal(await deepenTrack(p({ openedAt: T0 + 400 * H }), recent, f), recent);
  assert.equal(await deepenTrack(p({ openedAt: 0 }), recent, f), recent); assert.equal(w.calls, 0);
});
test('ранняя часть кэшируется, ошибка загрузки не ломает проверку и не кэшируется', async () => {
  clearDeepCache();
  const all = mk(T0, T0 + 500 * H), recent = all.slice(-300), { w, f } = pager(all), pos = p({ openedAt: T0 + 150 * H });
  await deepenTrack(pos, recent, f); const n = w.calls; await deepenTrack(pos, recent, f); assert.equal(w.calls, n);
  clearDeepCache();
  const bad = await deepenTrack(pos, recent, async () => { throw new Error('сеть'); }); assert.equal(bad, recent);
  const ok = await deepenTrack(pos, recent, f); assert.ok(ok.length > recent.length);
});
test('страниц не больше maxPages', async () => {
  clearDeepCache();
  const all = mk(T0, T0 + 2000 * H), recent = all.slice(-300), { w, f } = pager(all);
  await deepenTrack(p({ openedAt: T0 }), recent, f, { maxPages: 3 }); assert.equal(w.calls, 3);
});
