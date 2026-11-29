// Копии рынков для устройств, где источники закрыты: устройство, где всё открывается, раз в 6 часов отправляет акции, фонды и крипту в Google Таблицу.
import * as moex from './data/moex.js';
import * as okx from './data/okx.js';
import { putCopy, logged, hasCloud } from './data/copy.js';
import './netmap.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMES = { stocks: 'Акции MOEX', funds: 'Фонды MOEX', crypto: 'Крипта OKX' };
const KEY = (m) => 'share_t_' + m, TRY = (m) => 'share_try_' + m;
const EVERY = 6 * 3600e3, RETRY = 30 * 60e3;
const fmt = (t) => (t ? new Date(+t).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : 'ещё не отправлялась');
const slim = (a, n) => a.slice(-n).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v]);
const board = (list, id) => 'shares/boards/' + ((list.find((x) => x.id === id) || {}).board || 'TQTF');

const SRC = {
  stocks: {
    list: async () => (await moex.stocks([1, 2], { live: true })).slice(0, 40),
    jobs: (list) => [...list.flatMap((s, k) => [[s.id, '1d', 250], ...(k < 15 ? [[s.id, '1h', 300]] : [])]), ['IMOEX', '1d', 250]],
    load: (id, tf) => moex.candles(id, tf, id === 'IMOEX' ? 'index' : 'shares/boards/TQBR', { live: true }),
  },
  funds: {
    list: async () => { const l = (await moex.funds()).slice(0, 40); if (l.length < 5) throw new Error('Мосбиржа недоступна'); return l; },
    jobs: (list) => list.map((s) => [s.id, '1d', 250]),
    load: (id, tf, list) => moex.candles(id, tf, board(list, id), { live: true }),
  },
  crypto: {
    list: async () => okx.topUsdt(40, { live: true }),
    jobs: (list) => list.flatMap((s, k) => [[s.id, '4h', 300], [s.id, '1d', 300], ...(k < 15 ? [[s.id, '1h', 300]] : [])]),
    load: (id, tf) => okx.candles(id, tf, 300, { live: true }),
  },
};

export async function shareMarket(m, log = () => {}) {
  const S = SRC[m];
  log(NAMES[m] + ': проверяю доступ…');
  const list = await S.list();
  const jobs = S.jobs(list), cs = {};
  let i = 0, done = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const [id, tf, n] = jobs[i++];
      try { const c = await S.load(id, tf, list); if (c.length > 10) (cs[id] ||= {})[tf] = slim(c, n); } catch { /* пропуск */ }
      log(`${NAMES[m]}: загружено ${++done} из ${jobs.length}`);
      await sleep(120);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  const ok = list.filter((s) => cs[s.id] && cs[s.id]['1d']);
  if (ok.length < 5) throw new Error('получено слишком мало данных');
  log(NAMES[m] + ': отправляю в таблицу…');
  const r = await putCopy(m, { list: ok, candles: cs });
  localStorage.setItem(KEY(m), String(Date.now()));
  return r;
}

export async function shareAll(log = () => {}) {
  const out = [];
  for (const m of Object.keys(SRC)) {
    try { const r = await shareMarket(m, log); out.push({ m, ok: true, n: r.tickers }); } catch (e) { out.push({ m, ok: false, err: e.message }); }
  }
  return out;
}

let running = false;
async function auto() {
  if (running || document.visibilityState !== 'visible') return;
  if (!logged() || !(await hasCloud())) return;
  for (const m of Object.keys(SRC)) {
    const now = Date.now();
    if (now - (+localStorage.getItem(KEY(m)) || 0) < EVERY || now - (+localStorage.getItem(TRY(m)) || 0) < RETRY) continue;
    localStorage.setItem(TRY(m), String(now)); running = true;
    try { await shareMarket(m); } catch { /* тихо: повторим через 30 минут */ } finally { running = false; }
  }
}
setTimeout(auto, 25000);
setInterval(auto, 10 * 60e3);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(auto, 3000); });

function lines() { return Object.keys(SRC).map((m) => `<li>${NAMES[m]}: ${fmt(localStorage.getItem(KEY(m)))}</li>`).join(''); }

function mount() {
  const w = $('cfgData');
  if (!w || $('shareBox')) return;
  const b = document.createElement('div');
  b.id = 'shareBox';
  b.innerHTML = `<h3>Копии рынков для других устройств</h3><p class="hint">Если на этом устройстве открываются Мосбиржа и OKX (например, с VPN), оно раз в 6 часов само отправляет акции, фонды и крипту в вашу Google Таблицу, пока приложение открыто. Устройства, где источники закрыты, берут данные оттуда. Нужен вход в аккаунт с облаком. Последняя отправка с этого устройства:</p><ul id="shareList">${lines()}</ul><button class="btn sm" id="shareGo">Отправить копии сейчас</button><p class="hint" id="shareMsg"></p>`;
  w.appendChild(b);
  $('shareGo').onclick = async () => {
    const msg = $('shareMsg');
    if (!logged()) { msg.textContent = 'Сначала войдите в аккаунт с облаком (значок профиля).'; return; }
    $('shareGo').disabled = true;
    const res = await shareAll((t) => { msg.textContent = t; });
    msg.textContent = res.map((r) => `${NAMES[r.m]}: ${r.ok ? 'отправлено ' + r.n : 'не удалось (' + r.err + ')'}`).join('. ');
    $('shareList').innerHTML = lines();
    $('shareGo').disabled = false;
  };
}
new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
mount();
