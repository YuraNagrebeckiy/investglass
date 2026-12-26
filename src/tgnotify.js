// Уведомления об автоторговле в Telegram: вход и выход виртуальных сделок приходят карточкой от вашего бота: биржа или брокер, номер сделки на счёте, суммы в валюте счёта, графики, если позиция найдена в хранилище.
// Слушает всплывающие окна автоторговли (alerts.js, блок #toasts), поэтому автоторговлю менять не нужно. По названию актива из окна ищется открытая (для входа) или недавно закрытая (для выхода) позиция:
// из неё берутся горизонт, вход, стоп, цель, оценка 0–100, залог, объёмы, комиссии, фандинг и результат (engine/tgcard.js), а графики (старший таймфрейм с историей и основной с RSI и MACD, таймфреймы указаны на графиках) строятся по реальным свечам (tgcharts.js).
// Номер сделки считается по счёту брокера (у каждого брокера свой счёт и свои номера с начала запуска). Внизу карточки «Состояние депозитов» по счетам автоторговли.
// Если позицию или свечи получить не удалось, уходит прежний текст с пометкой о причине. Сообщения уходят напрямую с этой страницы в Telegram Bot API, значит работают, пока страница открыта (как и сама автоторговля на статическом сайте).
// Если Telegram недоступен (сеть, блокировка, ошибка сервера), текст сообщения сохраняется в очередь и отправляется при первой возможности в течение 6 часов, с пометкой о задержке; неверный токен или чат в очередь не попадают.
// Токен бота по умолчанию хранится в аккаунте (ключ ig_tg), по желанию только на этом устройстве (tg_cfg).
import { TG_DEFAULTS, kindOf, wanted, format, fresh, parseChat, validToken, validChat, explain } from './engine/tgmsg.js';
import { dealMessage, keyParts } from './engine/tgdeal.js';
import { dealCard, dealNo } from './engine/tgcard.js';
import { tgCharts, loadByTf } from './tgcharts.js';
import { horizonSpec } from './engine/horizons.js';
import { createStore, idbBackend } from './store/simstore.js';
import { store as cab } from './ledgerstore.js';
import { frozenOf } from './engine/cabinetlink.js';
import { CURRENCY } from './engine/autocfg.js';
import { svgToPng } from './chartimg.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>\"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]));
const rd = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const cfg = () => ({ ...TG_DEFAULTS, ...(rd('ig_tg') || rd('tg_cfg') || {}) });
function save(c) {
  const s = JSON.stringify(c);
  try {
    if (c.cloud) { localStorage.setItem('ig_tg', s); localStorage.removeItem('tg_cfg'); } else { localStorage.setItem('tg_cfg', s); localStorage.removeItem('ig_tg'); }
  } catch { /* нет места */ }
}
const setLast = (ok, text) => { try { localStorage.setItem('tg_last', JSON.stringify({ at: Date.now(), ok, text })); } catch { /* нет места */ } };
let busy = false;

// Очередь повторной отправки: сообщение не теряется, если Telegram временно недоступен.
const QK = 'tgn_queue', QMAX_AGE = 6 * 3600e3;
const qread = () => (rd(QK) || []).filter((x) => x && x.text && Date.now() - x.at < QMAX_AGE);
const qwrite = (q) => { try { localStorage.setItem(QK, JSON.stringify(q.slice(-30))); } catch { /* нет места */ } };
const enqueue = (text) => { const q = qread(); q.push({ text, at: Date.now() }); qwrite(q); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(token, method, params) {
  const url = `https://api.telegram.org/bot${token}/${method}`, ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, params ? { method: 'POST', body: new URLSearchParams(params), signal: ctl.signal } : { signal: ctl.signal });
    const j = await r.json().catch(() => null);
    return { j, status: r.status };
  } catch (e) {
    return { j: null, status: 0, net: e.name === 'AbortError' ? 'Telegram не ответил за 15 с' : 'api.telegram.org не открывается из этой сети (регион, провайдер, VPN или блокировщик)' };
  } finally { clearTimeout(t); }
}
// fromQueue: сообщение уже из очереди (при неудаче не ставится в очередь повторно).
async function send(text, c = cfg(), fromQueue = false) {
  const r = await api(c.token.trim(), 'sendMessage', { chat_id: c.chat.trim(), text: text.slice(0, 4000), disable_web_page_preview: 'true' });
  const ok = !!(r.j && r.j.ok), why = r.net || explain(r.j, r.status), retry = !ok && (!!r.net || r.status === 429 || r.status >= 500);
  setLast(ok, ok ? 'сообщение отправлено' : retry && !fromQueue ? why + ' (сообщение в очереди, отправлю при появлении связи)' : why);
  if (retry && !fromQueue) enqueue(text);
  return { ok, why, retry };
}
let flushing = false;
async function flushQueue() {
  if (flushing) return;
  const q = qread();
  if (!q.length) { if (rd(QK)) qwrite([]); return; }
  const c = cfg();
  if (!c.on || !validToken(c.token) || !validChat(c.chat)) return;
  flushing = true;
  try {
    const left = [];
    for (let i = 0; i < q.length; i++) {
      const r = await send('⏱ Сообщение задержалось из-за связи с Telegram.\n' + q[i].text, c, true);
      if (r.ok) await sleep(1100);
      else if (r.retry) { left.push(...q.slice(i)); break; }
    }
    qwrite(left);
  } finally { flushing = false; draw(); }
}
async function photo(c, blob, caption) {
  const fd = new FormData();
  fd.append('chat_id', c.chat.trim()); fd.append('photo', blob, 'chart.png');
  if (caption) fd.append('caption', caption);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${c.token.trim()}/sendPhoto`, { method: 'POST', body: fd, signal: ctl.signal });
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) throw new Error((j && j.description) || 'Telegram ответил ошибкой ' + r.status);
    return j.result;
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'Telegram не ответил за 45 с' : e.message === 'Failed to fetch' ? 'api.telegram.org не открывается из этой сети' : e.message); } finally { clearTimeout(t); }
}

// Позиция по названию актива из окна автоторговли: для входа открытая, для выхода закрытая; берётся самая свежая. Возвращает позицию, класс счёта и все позиции этого счёта (для номера сделки).
const stores = {};
const store = (cls) => (stores[cls] ||= createStore(idbBackend('investglass-sim-' + cls)));
async function findPosition(kind, text) {
  const id = String(text || '').split(/[\s:]/)[0], found = [];
  if (!id) return null;
  for (const cls of ['crypto', 'moex']) {
    try {
      const list = await store(cls).listPositions();
      for (const p of list) {
        if (String(p.id || '').split(':')[1] !== id) continue;
        if (kind === 'entry' ? p.status === 'closed' : p.status !== 'closed') continue;
        found.push({ p, cls, list });
      }
    } catch { /* хранилище этого класса недоступно */ }
  }
  const at = (h) => h.p.exitT || h.p.entryT || h.p.openT || h.p.t || 0;
  found.sort((a, b) => at(b) - at(a));
  return found[0] || null;
}
// Название брокера в кабинете и состояние счетов автоторговли: выделено, результат по закрытым.
const brokerName = (cls) => { try { const fz = cab && cab.read ? frozenOf(cab.read(), cls) : null; return (fz && fz.name) || (cls === 'crypto' ? 'OKX' : 'Мосбиржа'); } catch { return cls === 'crypto' ? 'OKX' : 'Мосбиржа'; } };
async function depositsOf() {
  const out = [];
  for (const cls of ['crypto', 'moex']) {
    try {
      const fz = cab && cab.read ? frozenOf(cab.read(), cls) : null, acc = fz ? await store(cls).getAccount() : null;
      if (fz && acc) out.push({ name: fz.name || brokerName(cls), cur: CURRENCY[cls], budget: acc.budget, realized: acc.realized });
    } catch { /* счёт недоступен: пропускаем */ }
  }
  return out;
}
async function sendDeal(kind, title, text, c) {
  const base = format(kind, title, text);
  let hit = null;
  try { hit = await findPosition(kind, text); } catch { /* уйдёт обычный текст */ }
  if (!hit) return send(base, c);
  const p = hit.p, { market, id, hz } = keyParts(p);
  let ch = { svgs: [], why: '', tfs: '' };
  try {
    const spec = horizonSpec(market, hz), byTf = await loadByTf(market, id, spec), fin = Number.isFinite;
    ch = tgCharts({ name: id, dir: p.dir, plan: { entry: p.entry, stop: fin(p.stop0) ? p.stop0 : p.stop, tp: fin(p.tp0) ? p.tp0 : p.tp }, spec, byTf, exitPrice: kind === 'exit' ? p.exit : null });
  } catch (e) { ch = { svgs: [], why: e.message, tfs: '' }; }
  let deposits = [], no = '—';
  try { deposits = await depositsOf(); no = dealNo(hit.list, p); } catch { /* без номера и депозитов */ }
  const card = (o) => { try { return dealCard(kind, p, { broker: brokerName(hit.cls), no, deposits, ...o }); } catch { const t = dealMessage(kind, p, { base, ...o }); return { caption: t, deposits: '', full: t }; } };
  let ok = false, why = ch.why;
  if (ch.svgs.length) {
    try {
      const k = card({ tfs: ch.tfs }), whole = k.deposits ? k.caption + '\n\n' + k.deposits : k.caption, cap = whole.length <= 1000 ? whole : k.caption;
      const pngs = await Promise.all(ch.svgs.map((s) => svgToPng(s)));
      await photo(c, pngs[0], cap);
      ok = true;
      for (const b of pngs.slice(1)) { try { await photo(c, b, ''); } catch { /* второй график не обязателен */ } }
      if (cap !== whole && k.deposits) await send(k.deposits, c);
    } catch (e) { if (!ok) why = e.message; }
  }
  if (ok) { setLast(true, 'сообщение с графиками отправлено'); return { ok: true, why: '' }; }
  return send(card({ why: why || 'причина неизвестна' }).full, c);
}
let chain = Promise.resolve();
const sent = new Map();
function onToast(el) {
  const title = el.firstChild ? el.firstChild.textContent : '', text = el.lastChild ? el.lastChild.textContent : '', kind = kindOf(title), c = cfg();
  if (!wanted(kind, c) || !fresh(sent, title + '|' + text)) return;
  chain = chain.then(() => (kind === 'entry' || kind === 'exit' ? sendDeal(kind, title, text, c) : send(format(kind, title, text), c))).then((r) => { if (r && r.ok) flushQueue(); draw(); }).catch(() => {});
}
function watchToasts() {
  const box = $('toasts');
  if (!box) return false;
  new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains('toast')) onToast(n); }).observe(box, { childList: true });
  return true;
}

function draw() {
  const box = $('tgBox');
  if (!box) return;
  const c = cfg(), last = rd('tg_last'), qn = qread().length;
  box.innerHTML = `<details><summary><b>Telegram</b> <span class="hint">уведомления о сделках автоторговли: ${c.on && validToken(c.token) && validChat(c.chat) ? 'включены' : 'выключены'}</span></summary>
  <p class="hint">Бот присылает карточку, когда автоторговля открывает или закрывает виртуальную сделку: биржа или брокер и номер сделки на счёте, название (#тикер, направление, горизонт), план со стопом и целью в деньгах и в процентах от своих денег, залог, объёмы, комиссии, фандинг, итог, состояние депозитов и два графика (старший таймфрейм с историей и основной с RSI и MACD). Работает, пока страница открыта. Если Telegram недоступен, сообщение ждёт в очереди до 6 часов и уходит при появлении связи. 1) В Telegram откройте @BotFather, создайте бота и скопируйте токен. 2) Напишите своему боту любое сообщение. 3) Вставьте токен и нажмите «Найти мой чат». ${c.cloud ? 'Токен хранится в вашем аккаунте и подтягивается на других устройствах (в Google Таблице, как и остальные данные аккаунта).' : 'Токен хранится только на этом устройстве.'}</p>
  <div class="row"><input type="password" id="tgTok" placeholder="Токен бота (123456:AA…)" autocomplete="off" value="${esc(c.token)}"><input type="text" id="tgChat" placeholder="Номер чата" inputmode="numeric" value="${esc(c.chat)}" style="max-width:150px"><button class="mini" id="tgFind"${busy ? ' disabled' : ''}>Найти мой чат</button></div>
  <div class="row"><label><input type="checkbox" id="tgOn"${c.on ? ' checked' : ''}> Присылать в Telegram</label><label><input type="checkbox" id="tgEn"${c.entries ? ' checked' : ''}> Входы</label><label><input type="checkbox" id="tgEx"${c.exits ? ' checked' : ''}> Выходы</label><label><input type="checkbox" id="tgSv"${c.service ? ' checked' : ''}> Служебные (нет денег, выключение)</label><label><input type="checkbox" id="tgCl"${c.cloud ? ' checked' : ''}> Хранить в аккаунте</label></div>
  <div class="row"><button class="btn sm" id="tgSave">Сохранить</button><button class="btn sm ghost" id="tgTest"${busy ? ' disabled' : ''}>Отправить проверку</button></div>
  ${busy ? '<p class="hint">Связь с Telegram…</p>' : last ? `<p class="hint" style="color:var(${last.ok ? '--ok' : '--bad'})">Последняя отправка ${new Date(last.at).toLocaleTimeString('ru-RU', { timeStyle: 'short' })}: ${esc(last.text)}</p>` : ''}${qn ? `<p class="hint">В очереди на повторную отправку: ${qn}.</p>` : ''}</details>`;
  const read = () => ({ ...cfg(), token: $('tgTok').value.trim(), chat: $('tgChat').value.trim(), on: $('tgOn').checked, entries: $('tgEn').checked, exits: $('tgEx').checked, service: $('tgSv').checked, cloud: $('tgCl').checked });
  $('tgSave').onclick = () => {
    const n = read();
    if (n.on && !validToken(n.token)) { setLast(false, 'токен выглядит неверно: он состоит из цифр, двоеточия и букв'); draw(); return; }
    if (n.on && !validChat(n.chat)) { setLast(false, 'номер чата должен быть числом: нажмите «Найти мой чат»'); draw(); return; }
    save(n); setLast(true, 'настройки сохранены'); draw();
  };
  $('tgFind').onclick = async () => {
    const n = read();
    if (!validToken(n.token)) { setLast(false, 'сначала вставьте токен бота'); draw(); return; }
    busy = true; draw();
    const r = await api(n.token, 'getUpdates'), ch = parseChat(r.j);
    busy = false;
    if (ch) { n.chat = ch.id; save(n); setLast(true, `чат найден: ${ch.title || ch.id}. Нажмите «Отправить проверку»`); }
    else setLast(false, r.net || explain(r.j, r.status) || 'сообщений боту пока нет: напишите ему /start и повторите');
    draw();
  };
  $('tgTest').onclick = async () => {
    const n = read();
    if (!validToken(n.token) || !validChat(n.chat)) { setLast(false, 'нужны токен и номер чата'); draw(); return; }
    save(n); busy = true; draw();
    await send('✅ InvestGlass: Telegram подключён. Сюда будут приходить входы и выходы автоторговли (виртуальные сделки).', n, true);
    busy = false; draw();
  };
}
function mount() {
  const ap = $('apBox');
  if (!ap || $('tgBox')) return;
  const b = document.createElement('div');
  b.id = 'tgBox'; b.style.margin = '8px 0';
  ap.insertAdjacentElement('afterend', b);
  draw();
}
if (typeof document !== 'undefined') {
  if (!watchToasts()) { const w = new MutationObserver(() => { if (watchToasts()) w.disconnect(); }); w.observe(document.body, { childList: true }); }
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  mount();
  setInterval(flushQueue, 60000);
  setTimeout(flushQueue, 10000);
}
