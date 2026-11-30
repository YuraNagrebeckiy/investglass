// Копия данных для устройств, где источники закрыты: устройство с открытым доступом (например, с VPN) отправляет акции, фонды, IMOEX и крипту в Google Таблицу.
import * as moex from './data/moex.js';
import * as okx from './data/okx.js';
import { putCopy } from './data/cloudfx.js';

const $ = (id) => document.getElementById(id);
const LAST = (k) => 'copyshare_t_' + k, TRY = (k) => 'copyshare_try_' + k;
const prof = () => localStorage.getItem('ig_user') || '';
const tok = () => sessionStorage.getItem('cloud_tok') || localStorage.getItem('cloud_tok');
const logged = () => { try { const s = JSON.parse(sessionStorage.getItem('auth_session') || localStorage.getItem('auth_session')); return !!(s && s.name === prof() && tok()); } catch { return false; } };
const fmt = (t) => (t ? new Date(+t).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : 'ещё не отправлялась');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slim = (a, n) => a.slice(-n).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v]);

async function pool(jobs, run, size, gap, log) {
  let i = 0, done = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const j = jobs[i++];
      try { await run(j); } catch { /* пропуск */ }
      log(`Загружено ${++done} из ${jobs.length}`);
      await sleep(gap);
    }
  };
  await Promise.all(Array.from({ length: size }, worker));
}

export async function shareStocks(log = () => {}) {
  log('Проверяю, открывается ли Мосбиржа…');
  const st = (await moex.stocks([1, 2], { live: true })).slice(0, 40);
  let fd = [];
  try { fd = (await moex.funds({ live: true })).filter((x) => x.vol > 0).slice(0, 40); } catch { /* фонды необязательны */ }
  const list = [...st, ...fd], cs = {}, jobs = [];
  list.forEach((s, k) => { jobs.push([s.id, '1d', s.board]); if (k < 15) jobs.push([s.id, '1h', s.board]); });
  jobs.push(['IMOEX', '1d', 'index']);
  await pool(jobs, async ([id, tf, board]) => {
    const c = await moex.candles(id, tf, board === 'index' ? 'index' : 'shares/boards/' + board, { live: true });
    if (c.length > 10) (cs[id] ||= {})[tf] = slim(c, tf === '1d' ? 250 : 300);
  }, 4, 120, log);
  const ok = list.filter((s) => cs[s.id] && cs[s.id]['1d']);
  if (ok.filter((s) => s.board === 'TQBR').length < 5) throw new Error('получено слишком мало данных, попробуйте позже');
  log('Отправляю в Google Таблицу…');
  const r = await putCopy('stocks', { n: prof(), t: tok(), d: { list: ok, candles: cs } });
  localStorage.setItem(LAST('stocks'), String(Date.now()));
  return { ...r, funds: ok.filter((s) => s.board !== 'TQBR').length };
}

export async function shareCrypto(log = () => {}) {
  log('Проверяю, открывается ли OKX…');
  const list = await okx.topUsdt(100, { live: true }), cs = {}, jobs = [];
  list.forEach((s, k) => { jobs.push([s.id, '4h', 150]); jobs.push([s.id, '1d', 150]); if (k < 20) jobs.push([s.id, '1h', 120]); });
  await pool(jobs, async ([id, tf, n]) => {
    const c = await okx.candles(id, tf, n, { live: true });
    if (c.length > 10) (cs[id] ||= {})[tf] = slim(c, n);
  }, 4, 450, log);
  const ok = list.filter((s) => cs[s.id] && cs[s.id]['1d']);
  if (ok.length < 20) throw new Error('получено слишком мало данных, попробуйте позже');
  log('Отправляю в Google Таблицу…');
  const r = await putCopy('crypto', { n: prof(), t: tok(), d: { list: ok, candles: cs } });
  localStorage.setItem(LAST('crypto'), String(Date.now()));
  return r;
}

const KINDS = { stocks: ['Акции, фонды, IMOEX', shareStocks], crypto: ['Крипта OKX', shareCrypto] };

async function auto() {
  if (!logged()) return;
  for (const [k, [, fn]] of Object.entries(KINDS)) {
    if (Date.now() - (+localStorage.getItem(LAST(k)) || 0) < 12 * 3600e3) continue;
    if (Date.now() - (+localStorage.getItem(TRY(k)) || 0) < 30 * 60e3) continue;
    localStorage.setItem(TRY(k), String(Date.now()));
    try { await fn(); } catch { /* тихо: источник на этом устройстве закрыт, повторим через 30 минут */ }
  }
}
setTimeout(auto, 30000);
setInterval(auto, 30 * 60e3);

function mount() {
  const w = $('cfgData');
  if (!w || $('shareBox')) return;
  const b = document.createElement('div');
  b.id = 'shareBox';
  b.innerHTML = `<h3>Копия данных для других устройств</h3><p class="hint">Если на этом устройстве открываются Мосбиржа и OKX (например, с VPN), оно само отправляет копию в вашу Google Таблицу, пока приложение открыто: не чаще раза в 12 часов. Другие устройства, где источники закрыты, читают копию оттуда. Нужен вход в аккаунт с облаком.</p>${Object.entries(KINDS).map(([k, [n]]) => `<p class="hint">${n}: последняя отправка <b id="shL_${k}">${fmt(localStorage.getItem(LAST(k)))}</b></p>`).join('')}<button class="btn sm" id="shareGo">Отправить копии сейчас</button><p class="hint" id="shareMsg"></p>`;
  w.appendChild(b);
  $('shareGo').onclick = async () => {
    const m = $('shareMsg');
    if (!logged()) { m.textContent = 'Сначала войдите в аккаунт с облаком (значок профиля).'; return; }
    $('shareGo').disabled = true;
    const res = [];
    for (const [k, [n, fn]] of Object.entries(KINDS)) {
      try { const r = await fn((t) => { m.textContent = n + ': ' + t; }); res.push(`${n}: готово, ${r.tickers} шт.`); $('shL_' + k).textContent = fmt(localStorage.getItem(LAST(k))); } catch (e) { res.push(`${n}: не получилось (${e.message})`); }
    }
    m.textContent = res.join(' · ');
    $('shareGo').disabled = false;
  };
}
new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
mount();
