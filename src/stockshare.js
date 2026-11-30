// Копия рынков для устройств, где часть источников закрыта: устройство, у которого всё открывается (например, с VPN),
// отправляет в Google Таблицу акции, фонды и крипту, а остальные читают оттуда. Работает, пока приложение открыто.
import { stocks, funds, candles as mcandles, isMoneyMarket } from './data/moex.js';
import * as okx from './data/okx.js';
import { putData } from './data/cloudfx.js';
import { reachable } from './netcheck.js';
import './boot.js';

export const KINDS = { stocks: 'Акции MOEX', funds: 'Фонды MOEX', crypto: 'Крипта OKX' };
const lastKey = (k) => 'stockshare_t_' + k, tryKey = (k) => 'stockshare_try_' + k;
const prof = () => localStorage.getItem('ig_user') || '';
const tok = () => sessionStorage.getItem('cloud_tok') || localStorage.getItem('cloud_tok');
const logged = () => { try { const s = JSON.parse(sessionStorage.getItem('auth_session') || localStorage.getItem('auth_session')); return !!(s && s.name === prof() && tok()); } catch { return false; } };
const fmt = (t) => (t ? 'отправлено ' + new Date(+t).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : 'ещё не отправлялось');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slim = (a, n) => a.slice(-n).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v]);
export const last = (k) => fmt(localStorage.getItem(lastKey(k)));

// Что собирать для каждого рынка: список, задания на свечи и функция загрузки.
async function plan(kind) {
  if (kind === 'stocks') {
    const list = (await stocks([1, 2], { live: true })).slice(0, 40);
    return { list, gap: 120, jobs: [...list.map((s) => [s.id, '1d', 250]), ...list.slice(0, 15).map((s) => [s.id, '1h', 300]), ['IMOEX', '1d', 250]], load: (id, tf) => mcandles(id, tf, id === 'IMOEX' ? 'index' : 'shares/boards/TQBR', { live: true }) };
  }
  if (kind === 'funds') {
    const list = (await funds({ live: true })).filter((x) => !isMoneyMarket(x)).slice(0, 40), board = Object.fromEntries(list.map((x) => [x.id, x.board]));
    return { list, gap: 120, jobs: [...list.map((s) => [s.id, '1d', 200]), ...list.slice(0, 10).map((s) => [s.id, '1h', 300])], load: (id, tf) => mcandles(id, tf, 'shares/boards/' + board[id], { live: true }) };
  }
  const list = await okx.topUsdt(60, { live: true });
  return { list, gap: 300, jobs: [...list.map((s) => [s.id, '1d', 160]), ...list.map((s) => [s.id, '4h', 160]), ...list.slice(0, 12).map((s) => [s.id, '1h', 200])], load: (id, tf) => okx.candles(id, tf, 160, { live: true }) };
}

export async function shareKind(kind, log = () => {}) {
  log(`${KINDS[kind]}: проверяю доступ…`);
  const p = await plan(kind), cs = {};
  let i = 0, done = 0;
  const worker = async () => {
    while (i < p.jobs.length) {
      const [id, tf, n] = p.jobs[i++];
      try { const c = await p.load(id, tf); if (c.length > 10) (cs[id] ||= {})[tf] = slim(c, n); } catch { /* пропуск */ }
      log(`${KINDS[kind]}: загружено ${++done} из ${p.jobs.length}`);
      await sleep(p.gap);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  const ok = p.list.filter((s) => cs[s.id] && (cs[s.id]['1d'] || cs[s.id]['4h']));
  if (ok.length < 5) throw new Error('получено слишком мало данных, попробуйте позже');
  log(`${KINDS[kind]}: отправляю в таблицу…`);
  const r = await putData(kind, { n: prof(), t: tok(), d: { list: ok, candles: cs } });
  localStorage.setItem(lastKey(kind), String(Date.now()));
  return r;
}

export async function shareAll(log = () => {}) {
  const out = {};
  for (const k of Object.keys(KINDS)) { try { out[k] = await shareKind(k, log); } catch (e) { out[k] = { error: e.message }; } }
  return out;
}

async function auto() {
  if (!logged() || document.hidden) return;
  for (const k of Object.keys(KINDS)) {
    if (Date.now() - (+localStorage.getItem(lastKey(k)) || 0) < 6 * 3600e3) continue;
    if (Date.now() - (+localStorage.getItem(tryKey(k)) || 0) < 30 * 60e3) continue;
    if (reachable(k === 'crypto' ? 'crypto' : 'moex') === false) continue;
    localStorage.setItem(tryKey(k), String(Date.now()));
    try { await shareKind(k); } catch { /* тихо: повтор через 30 минут */ }
  }
}
setTimeout(auto, 45000);
setInterval(auto, 30 * 60e3);
window.IGShare = { KINDS, shareKind, shareAll, last };
