// Копии рынков для устройств, где источник закрыт: устройство с открытым доступом отправляет акции, крипту и фонды в Google Таблицу.
import { stocks, candles, funds } from './data/moex.js';
import * as okx from './data/okx.js';
import { putSet } from './data/cloudfx.js';

const $ = (id) => document.getElementById(id);
const LAST = 'stockshare_t_', TRY = 'stockshare_try';
const prof = () => localStorage.getItem('ig_user') || '';
const tok = () => sessionStorage.getItem('cloud_tok') || localStorage.getItem('cloud_tok');
const logged = () => { try { const s = JSON.parse(sessionStorage.getItem('auth_session') || localStorage.getItem('auth_session')); return !!(s && s.name === prof() && tok()); } catch { return false; } };
const fmt = (t) => (t ? new Date(+t).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : 'ещё не отправлялась');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slim = (a, n) => a.slice(-n).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v]);

async function pool(jobs, fn, step, size = 4, gap = 150) {
  const cs = {};
  let i = 0, done = 0;
  const w = async () => {
    while (i < jobs.length) {
      const [id, tf] = jobs[i++];
      try { const c = await fn(id, tf); if (c.length > 10) (cs[id] ||= {})[tf] = slim(c, tf === '1h' ? 300 : 250); } catch { /* пропуск */ }
      step(++done, jobs.length);
      await sleep(gap);
    }
  };
  await Promise.all(Array.from({ length: size }, w));
  return cs;
}

const SETS = {
  stocks: {
    name: 'Акции MOEX', hours: 6,
    async gather(step) {
      const list = (await stocks([1, 2], { live: true })).slice(0, 40), jobs = [];
      list.forEach((s, k) => { jobs.push([s.id, '1d']); if (k < 15) jobs.push([s.id, '1h']); });
      jobs.push(['IMOEX', '1d']);
      const cs = await pool(jobs, (id, tf) => candles(id, tf, id === 'IMOEX' ? 'index' : 'shares/boards/TQBR', { live: true }), step);
      return { list, cs };
    },
  },
  funds: {
    name: 'Фонды MOEX', hours: 6,
    async gather(step) {
      const list = (await funds({ live: true })).filter((x) => x.vol > 0).slice(0, 40), jobs = [], board = {};
      list.forEach((s, k) => { board[s.id] = s.board; jobs.push([s.id, '1d']); if (k < 10) jobs.push([s.id, '1h']); });
      const cs = await pool(jobs, (id, tf) => candles(id, tf, 'shares/boards/' + (board[id] || 'TQTF'), { live: true }), step);
      return { list, cs };
    },
  },
  crypto: {
    name: 'Крипта OKX', hours: 3,
    async gather(step) {
      const list = await okx.topUsdt(60, { live: true }), jobs = [];
      list.forEach((s, k) => { jobs.push([s.id, '1d'], [s.id, '4h']); if (k < 15) jobs.push([s.id, '1h']); });
      const cs = await pool(jobs, (id, tf) => okx.candles(id, tf, 300, { live: true }), step, 4, 220);
      return { list, cs };
    },
  },
};

export async function shareSet(set, log = () => {}) {
  const S = SETS[set];
  log(S.name + ': проверяю источник…');
  const { list, cs } = await S.gather((d, n) => log(`${S.name}: загружено ${d} из ${n}`));
  const ok = list.filter((s) => cs[s.id] && (cs[s.id]['1d'] || cs[s.id]['4h']));
  if (ok.length < 5) throw new Error('получено слишком мало данных');
  log(S.name + ': отправляю в таблицу…');
  const r = await putSet(set, { n: prof(), t: tok(), d: { list: ok, candles: cs } });
  localStorage.setItem(LAST + set, String(Date.now()));
  return r;
}

export async function shareAll(log = () => {}, force = false) {
  const out = [];
  for (const set of Object.keys(SETS)) {
    const due = force || Date.now() - (+localStorage.getItem(LAST + set) || 0) >= SETS[set].hours * 3600e3;
    if (!due) continue;
    try { out.push([set, true, await shareSet(set, log)]); } catch (e) { out.push([set, false, e.message]); }
  }
  return out;
}

async function auto() {
  if (!logged() || document.hidden) return;
  if (Date.now() - (+localStorage.getItem(TRY) || 0) < 30 * 60e3) return;
  localStorage.setItem(TRY, String(Date.now()));
  try { await shareAll(); } catch { /* тихо: повторим через 30 минут */ }
}
setTimeout(auto, 30000);
setInterval(auto, 30 * 60e3);

function lastLine() { return Object.keys(SETS).map((k) => `${SETS[k].name}: ${fmt(localStorage.getItem(LAST + k))}`).join('; '); }
function mount() {
  const w = $('cfgData') || document.querySelector('#cfgSheet .panel');
  if (!w || $('shareBox')) return;
  const b = document.createElement('div');
  b.id = 'shareBox';
  b.innerHTML = '<h3>Копия рынков для других устройств</h3><p class="hint">Если на этом устройстве открываются Мосбиржа или OKX, оно само отправляет акции, фонды и крипту в вашу таблицу (раз в 3–6 часов, пока приложение открыто и вы вошли в аккаунт). Остальные устройства читают оттуда, когда прямой доступ закрыт.</p><p class="hint" id="shareLast"></p><button class="btn sm" id="shareGo">Отправить копию сейчас</button><p class="hint" id="shareMsg"></p>';
  w.appendChild(b);
  b.querySelector('#shareLast').textContent = lastLine();
  $('shareGo').onclick = async () => {
    const m = $('shareMsg');
    if (!logged()) { m.textContent = 'Сначала войдите в аккаунт с облаком (значок профиля).'; return; }
    $('shareGo').disabled = true;
    const res = await shareAll((t) => { m.textContent = t; }, true);
    m.textContent = res.map(([k, ok, r]) => (ok ? `${SETS[k].name}: отправлено ${r.tickers} шт.` : `${SETS[k].name}: не получилось (${r})`)).join('. ');
    $('shareLast').textContent = lastLine();
    $('shareGo').disabled = false;
  };
}
new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
mount();
