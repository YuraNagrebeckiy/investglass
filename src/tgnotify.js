// Уведомления об автоторговле в Telegram: вход и выход виртуальных сделок приходят сообщением от вашего бота.
// Слушает всплывающие окна автоторговли (alerts.js, блок #toasts), поэтому автоторговлю менять не нужно. Сообщения уходят напрямую с этой страницы в Telegram Bot API,
// значит работают, пока страница открыта (как и сама автоторговля на статическом сайте). Токен бота по умолчанию хранится в аккаунте (ключ ig_tg), по желанию только на этом устройстве (tg_cfg).
import { TG_DEFAULTS, kindOf, wanted, format, fresh, parseChat, validToken, validChat, explain } from './engine/tgmsg.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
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
async function send(text, c = cfg()) {
  const r = await api(c.token.trim(), 'sendMessage', { chat_id: c.chat.trim(), text, disable_web_page_preview: 'true' });
  const ok = !!(r.j && r.j.ok), why = r.net || explain(r.j, r.status);
  setLast(ok, ok ? 'сообщение отправлено' : why);
  return { ok, why };
}
let chain = Promise.resolve();
const sent = new Map();
function onToast(el) {
  const title = el.firstChild ? el.firstChild.textContent : '', text = el.lastChild ? el.lastChild.textContent : '', kind = kindOf(title), c = cfg();
  if (!wanted(kind, c) || !fresh(sent, title + '|' + text)) return;
  chain = chain.then(() => send(format(kind, title, text), c)).then(() => draw()).catch(() => {});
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
  const c = cfg(), last = rd('tg_last');
  box.innerHTML = `<details><summary><b>Telegram</b> <span class="hint">уведомления о сделках автоторговли: ${c.on && validToken(c.token) && validChat(c.chat) ? 'включены' : 'выключены'}</span></summary>
  <p class="hint">Бот присылает сообщение, когда автоторговля открывает или закрывает виртуальную сделку. Работает, пока страница открыта. 1) В Telegram откройте @BotFather, создайте бота и скопируйте токен. 2) Напишите своему боту любое сообщение. 3) Вставьте токен и нажмите «Найти мой чат». ${c.cloud ? 'Токен хранится в вашем аккаунте и подтягивается на других устройствах (в Google Таблице, как и остальные данные аккаунта).' : 'Токен хранится только на этом устройстве.'}</p>
  <div class="row"><input type="password" id="tgTok" placeholder="Токен бота (123456:AA…)" autocomplete="off" value="${esc(c.token)}"><input type="text" id="tgChat" placeholder="Номер чата" inputmode="numeric" value="${esc(c.chat)}" style="max-width:150px"><button class="mini" id="tgFind"${busy ? ' disabled' : ''}>Найти мой чат</button></div>
  <div class="row"><label><input type="checkbox" id="tgOn"${c.on ? ' checked' : ''}> Присылать в Telegram</label><label><input type="checkbox" id="tgEn"${c.entries ? ' checked' : ''}> Входы</label><label><input type="checkbox" id="tgEx"${c.exits ? ' checked' : ''}> Выходы</label><label><input type="checkbox" id="tgSv"${c.service ? ' checked' : ''}> Служебные (нет денег, выключение)</label><label><input type="checkbox" id="tgCl"${c.cloud ? ' checked' : ''}> Хранить в аккаунте</label></div>
  <div class="row"><button class="btn sm" id="tgSave">Сохранить</button><button class="btn sm ghost" id="tgTest"${busy ? ' disabled' : ''}>Отправить проверку</button></div>
  ${busy ? '<p class="hint">Связь с Telegram…</p>' : last ? `<p class="hint" style="color:var(${last.ok ? '--ok' : '--bad'})">Последняя отправка ${new Date(last.at).toLocaleTimeString('ru-RU', { timeStyle: 'short' })}: ${esc(last.text)}</p>` : ''}</details>`;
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
    await send('✅ InvestGlass: Telegram подключён. Сюда будут приходить входы и выходы автоторговли (виртуальные сделки).', n);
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
}
