// Синхронизация данных аккаунта между устройствами через Google Таблицу (sheets/Code.gs и sheets/Sync.gs).
// У каждого ключа данных на сервере есть номер версии. Устройство отправляет изменённые ключи вместе с версией, на которой они основаны: если на сервере версия выше,
// запись не принимается, а устройство получает свежее значение, объединяет по правилам engine/syncmerge.js и отправляет повторно. Кабинет и журнал уходят сразу после изменения.
// Роль устройства (engine/devrole.js, ключ dev_role только на устройстве): основное устройство (торгует, шлёт в Telegram) никогда не перезагружает страницу из-за данных облака; устройство «только просмотр» данные получает, но ничего не отправляет в облако и в Telegram.
import { mergeKey } from './engine/syncmerge.js';
import { LOCAL_KEYS, isPrimary, mayPush } from './engine/devrole.js';
import { SECRET_KEYS } from './engine/secrets.js';
import { resetPlan, makeBackup, backupName, performReset, declineReset } from './engine/resetguard.js';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const RES = new Set(['ig_user', 'ig_users', 'ig_sound', 'ig_bsize', 'ig_theme']);
// Служебные ключи устройства (список совпадений, флаг работы автоторговли, её пульс и снимок настроек, журнал перезапусков страницы): они меняются постоянно и важны только этому устройству.
// В облако они не отправляются и из облака не принимаются: иначе каждое их изменение запускало бы синхронизацию и перезагрузку страницы на другом устройстве.
const LOCAL = new Set([...LOCAL_KEYS, ...SECRET_KEYS]);
const DEL = '__deleted__', LABEL = { ig_cabinet: 'Кабинет', ig_cabinetbak: 'Копия кабинета', ig_journal: 'Журнал' };
const profile = localStorage.getItem('ig_user') || '';
const PFX = profile ? 'u:' + profile + ':' : '';
const MK = 'cloud3_' + profile;
const role = () => { try { return localStorage.getItem('dev_role') || ''; } catch { return ''; } };
const trading = () => { try { return localStorage.getItem('ig_autotrade_run') === '1'; } catch { return false; } };
if (role() === 'viewer' && typeof window !== 'undefined' && window.fetch) { const f0 = window.fetch.bind(window); window.fetch = (u, o) => (String((u && u.url) || u).includes('api.telegram.org') ? Promise.reject(new TypeError('Failed to fetch')) : f0(u, o)); }
const MSG = { auth: 'Неверное имя или пароль.', nouser: 'Такого имени нет в облаке: создайте аккаунт.', locked: 'Слишком много неверных попыток, подождите 10 минут.', bad: 'Некорректный запрос.', rate: 'Слишком частые запросы, подождите минуту.' };
let cfg = null, meta = rdMeta(), busy = false, again = false, applying = false, timer = 0, timerAt = 0, status = '', lastOk = 0;

function rdMeta() {
  try { const m = JSON.parse(localStorage.getItem('cloud3_' + profile)); if (m && typeof m === 'object') return { ver: Number(m.ver) || 0, revs: m.revs || {}, dirty: m.dirty || {}, init: !!m.init }; } catch { /* нет метаданных */ }
  return { ver: 0, revs: {}, dirty: {}, init: false };
}
const saveMeta = () => { try { localStorage.setItem(MK, JSON.stringify(meta)); } catch { /* нет места */ } };
const tok = () => sessionStorage.getItem('cloud_tok') || localStorage.getItem('cloud_tok');
const accounts = () => { try { return JSON.parse(localStorage.getItem('auth_accounts')) || {}; } catch { return {}; } };
const sesName = () => { try { const s = JSON.parse(sessionStorage.getItem('auth_session') || localStorage.getItem('auth_session')); return s ? s.name : null; } catch { return null; } };
const active = () => !!(cfg && tok() && profile && accounts()[profile] && sesName() === profile);
const b64 = (u8) => btoa(String.fromCharCode(...u8));

// Прямой доступ к хранилищу, минуя подмену ключей по профилю (как в login.js).
function raw() {
  const fr = document.createElement('iframe');
  fr.style.display = 'none'; document.body.appendChild(fr);
  const P = fr.contentWindow.Storage.prototype;
  return { get: (k) => P.getItem.call(localStorage, k), set: (k, v) => P.setItem.call(localStorage, k, v), rm: (k) => P.removeItem.call(localStorage, k), done: () => fr.remove() };
}
function rawKeys() { const out = []; for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i)); return out; }

// Метка сброса в config/sheets.json (поле epoch): при смене метки данные устройства удаляются только после скачивания резервной копии и явного подтверждения (engine/resetguard.js).
const rawStore = () => { const st = raw(), keys = rawKeys(); return { keys: () => keys, get: st.get, set: st.set, rm: st.rm, done: st.done }; };
function guardPlan(epoch) { const st = rawStore(), p = resetPlan(st, epoch); st.done(); return p; }
function askReset(epoch, count) {
  if (document.getElementById('rsGate')) return;
  const st = rawStore(), ok = { downloaded: false, confirmed: false };
  const g = document.createElement('div'); g.id = 'rsGate';
  g.style.cssText = 'position:fixed;inset:0;z-index:400;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(0,0,0,.6);overflow:auto';
  g.innerHTML = `<div class="panel" style="max-width:460px;background:var(--bg1,#fff);color:inherit;padding:16px;border-radius:14px"><h2>Требуется сброс данных</h2><p>Изменилась метка сброса. На этом устройстве найдено записей: <b>${count}</b> (аккаунты, журнал, подборки, настройки). Сейчас ничего не удалено.</p><p class="warn">Файл резервной копии содержит данные открытым текстом, в том числе токены и ключи. Храните его в надёжном месте.</p><div class="row"><button class="btn sm" id="rsDl">Скачать резервную копию</button></div><label class="chk"><input type="checkbox" id="rsOk" disabled> Я сохранил файл и согласен удалить данные этого устройства</label><div class="row"><button class="btn sm ghost" id="rsDel" disabled>Удалить данные</button><button class="btn sm" id="rsKeep">Оставить данные, ничего не удалять</button></div><p class="hint" id="rsMsg"></p></div>`;
  document.body.appendChild(g);
  const q = (id) => g.querySelector('#' + id), upd = () => { ok.confirmed = q('rsOk').checked; q('rsDel').disabled = !(ok.downloaded && ok.confirmed); };
  q('rsDl').onclick = () => {
    try {
      const b = makeBackup(st), url = URL.createObjectURL(new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' })), a = document.createElement('a');
      a.href = url; a.download = backupName(); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      ok.downloaded = true; q('rsOk').disabled = false; q('rsMsg').textContent = 'Файл скачан (записей: ' + b.count + '). Проверьте, что он сохранился.';
    } catch (e) { q('rsMsg').textContent = 'Не удалось создать копию: ' + e.message + '. Данные не удалены.'; }
  };
  q('rsOk').onchange = upd;
  q('rsDel').onclick = () => {
    const r = performReset(st, epoch, ok);
    if (!r.done) { q('rsMsg').textContent = 'Нужны скачанная копия и подтверждение.'; return; }
    st.done(); sessionStorage.removeItem('auth_session'); sessionStorage.removeItem('cloud_tok'); location.reload();
  };
  q('rsKeep').onclick = () => { declineReset(st, epoch); st.done(); location.reload(); };
}

async function deriveToken(name, pw) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('investglass-cloud:' + name.toLowerCase()), iterations: 120000 }, key, 256);
  return b64(new Uint8Array(bits));
}

// Любой запрос к таблице ограничен по времени: «зависшая» связь превращается в понятную ошибку.
async function call(body, ms = 25000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  let j;
  try {
    const r = await fetch(cfg.url, { method: 'POST', body: JSON.stringify(body), redirect: 'follow', signal: c.signal });
    j = await r.json();
  } catch (e) {
    const er = new Error(e.name === 'AbortError' ? 'таблица не ответила за ' + Math.round(ms / 1000) + ' с' : e.name === 'SyntaxError' ? 'таблица вернула не тот ответ: проверьте, что скрипт опубликован для «Всех» и обновлён до новой версии' : 'нет сети или таблица недоступна с этого подключения');
    er.code = 'net'; throw er;
  } finally { clearTimeout(t); }
  if (!j.ok) { const e = new Error(MSG[j.err] || j.err || 'ошибка'); e.code = j.err; throw e; }
  return j;
}
const post = (a, extra, ms) => call({ a, n: profile, t: tok(), ...(extra || {}) }, ms);

function collect() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k.startsWith(PFX)) continue;
    const name = k.slice(PFX.length);
    if (!name.startsWith('ig_') || RES.has(name) || LOCAL.has(name)) continue;
    const v = localStorage.getItem(name);
    if (v != null) out[name] = v;
  }
  return out;
}
function setLocal(k, v) { applying = true; try { localStorage.setItem(k, v); } finally { applying = false; } }
function removeLocal(k) { applying = true; try { localStorage.removeItem(k); } finally { applying = false; } }

// Проверяет защиту от петли: страница обновляется из-за облака не чаще одного раза в 3 минуты (метка в sessionStorage переживает перезагрузку).
// Основное устройство (роль «основное» или идёт автоторговля) не перезагружается вообще: новые данные уже записаны в хранилище и применятся при следующем открытии.
function reloadSoon() {
  if (isPrimary(role(), trading())) { status = 'Получены новые данные из облака. Это основное устройство (идёт торговля), страница не перезагружается: данные применятся при следующем открытии.'; draw(); return; }
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { status = 'Получены новые данные: страница обновится, когда вы закончите ввод.'; draw(); setTimeout(reloadSoon, 8000); return; }
  let last = 0;
  try { last = Number(sessionStorage.getItem('cloud_reload')) || 0; } catch { /* нет доступа */ }
  if (Date.now() - last < 180000) { status = 'Получены новые данные из облака: страница обновится при следующем открытии.'; draw(); return; }
  try { sessionStorage.setItem('cloud_reload', String(Date.now())); } catch { /* нет доступа */ }
  location.reload();
}

// Один цикл синхронизации: отправить изменённые ключи, получить чужие изменения, объединить, при конфликте повторить (до четырёх кругов).
// Устройство «только просмотр» только получает данные (отправляемых ключей нет).
async function sync(manual) {
  if (!active()) return;
  if (busy) { again = true; return; }
  busy = true; clearTimeout(timer); timerAt = 0;
  let changed = false;
  try {
    const send = mayPush(role());
    if (!meta.init) { if (send) Object.keys(collect()).forEach((k) => { meta.dirty[k] = 1; }); meta.init = true; saveMeta(); }
    for (let round = 0; round < 4; round++) {
      const d = {}, bk = {};
      for (const k of Object.keys(meta.dirty)) { if (LOCAL.has(k)) { delete meta.dirty[k]; continue; } if (!send) continue; const v = localStorage.getItem(k); d[k] = v === null ? null : v; bk[k] = meta.revs[k] || 0; }
      const j = await post('sync', { since: meta.ver, d, bk }, 60000);
      for (const [k, rev] of Object.entries(j.applied || {})) { meta.revs[k] = rev; delete meta.dirty[k]; }
      const incoming = { ...(j.delta || {}), ...(j.conflicts || {}) }, choices = [];
      for (const [k, o] of Object.entries(incoming)) {
        if (LOCAL.has(k)) { meta.revs[k] = o.rev; continue; }
        const conflict = !!(j.conflicts && j.conflicts[k]) || !!meta.dirty[k];
        if (!conflict) { if (o.value === DEL) removeLocal(k); else setLocal(k, o.value); meta.revs[k] = o.rev; changed = true; continue; }
        const mine = localStorage.getItem(k);
        if (o.value === DEL) { meta.revs[k] = o.rev; continue; }
        if (mine === null) { setLocal(k, o.value); meta.revs[k] = o.rev; delete meta.dirty[k]; changed = true; continue; }
        const r = mergeKey(k, mine, o.value);
        if (!r.ok) { choices.push([k, o]); continue; }
        meta.revs[k] = o.rev;
        if (r.value !== mine) { setLocal(k, r.value); changed = true; }
        if (r.value === o.value) delete meta.dirty[k]; else meta.dirty[k] = 1;
      }
      meta.ver = Number(j.ver) || meta.ver;
      for (const [k, o] of choices) {
        const cloud = confirm('«' + (LABEL[k] || k) + '» изменён на другом устройстве, и версии нельзя объединить автоматически.\n\nОК: взять облачную версию (изменения этого устройства будут потеряны).\nОтмена: оставить версию этого устройства (облачная будет заменена).');
        meta.revs[k] = o.rev;
        if (cloud) { setLocal(k, o.value); delete meta.dirty[k]; changed = true; } else meta.dirty[k] = 1;
      }
      saveMeta();
      if (!send || !Object.keys(meta.dirty).length) break;
    }
    lastOk = Date.now();
    status = (manual ? 'Синхронизировано' : 'Сохранено') + ' в ' + new Date().toLocaleTimeString('ru-RU', { timeStyle: 'short' }) + (send && Object.keys(meta.dirty).length ? '. Часть изменений ещё отправляется.' : '.');
  } catch (e) {
    if (e.code === 'auth') { try { sessionStorage.removeItem('cloud_tok'); localStorage.removeItem('cloud_tok'); } catch { /* нет доступа */ } status = 'Пароль изменён на другом устройстве или неверен: выйдите и войдите снова.'; }
    else status = 'Нет связи с таблицей: ' + e.message + '. Изменения сохранены на устройстве и уйдут при появлении связи.';
    saveMeta();
  }
  busy = false; draw();
  if (changed) reloadSoon();
  if (again) { again = false; setTimeout(sync, 200); }
}

// Лёгкая проверка: сравнивается только номер версии, полная загрузка идёт, если он изменился.
async function ping() {
  if (!active() || busy || document.hidden) return;
  try {
    const j = await post('ping', null, 15000); lastOk = Date.now();
    if (Number(j.ver) !== meta.ver || (mayPush(role()) && Object.keys(meta.dirty).length)) sync();
  } catch (e) { if (e.code === 'auth') sync(); }
}

const SP = Storage.prototype, setI = SP.setItem, delI = SP.removeItem;
const critical = (k) => k === 'ig_cabinet' || k === 'ig_journal';
function markDirty(name) {
  if (!active() || applying || !mayPush(role())) return;
  meta.dirty[name] = 1; saveMeta();
  const due = Date.now() + (critical(name) ? 400 : 3000);
  if (!timerAt || due < timerAt) { clearTimeout(timer); timerAt = due; timer = setTimeout(() => { timerAt = 0; sync(); }, due - Date.now()); }
}
SP.setItem = function (k, v) { const r = setI.call(this, k, v); if (typeof k === 'string' && k.startsWith('ig_') && !RES.has(k) && !LOCAL.has(k)) markDirty(k); return r; };
SP.removeItem = function (k) { const r = delI.call(this, k); if (typeof k === 'string' && k.startsWith('ig_') && !RES.has(k) && !LOCAL.has(k)) markDirty(k); return r; };

function draw() {
  const box = $('shBox'); if (!box) return;
  if (!cfg) { box.innerHTML = '<h3>Облако</h3><p class="hint">Сохранение в Google Таблицу не подключено. Инструкция в файле <b>sheets/README.md</b> репозитория.</p>'; return; }
  if (!accounts()[profile]) { box.innerHTML = '<h3>Облако</h3><p class="hint">Войдите под своим именем: тогда данные будут сохраняться в Google Таблицу.</p>'; return; }
  if (!active()) { box.innerHTML = '<h3>Облако</h3><p class="hint">Чтобы включить сохранение в Google Таблицу, выйдите и войдите снова с паролем.</p>' + (status ? `<p class="hint">${esc(status)}</p>` : ''); return; }
  const n = mayPush(role()) ? Object.keys(meta.dirty).length : 0;
  box.innerHTML = `<h3>Облако</h3><p>Данные аккаунта <b>${esc(profile)}</b> сохраняются в Google Таблице и открываются на других устройствах по тому же имени и паролю. Новое с другого устройства подтягивается само (проверка раз в 25 секунд и при возврате на вкладку), кабинет и журнал отправляются сразу.</p><p class="hint">${esc(status)}${n ? ' Ждут отправки: ' + n + '.' : ''}${lastOk ? ' Последняя связь: ' + new Date(lastOk).toLocaleTimeString('ru-RU', { timeStyle: 'short' }) + '.' : ''}</p><button class="btn sm ghost" id="shSync">Синхронизировать</button><p class="hint" style="margin-top:8px">Роль этого устройства: <select id="shRole"><option value="">обычное</option><option value="primary">основное (торгует и шлёт в Telegram, страница не перезагружается из-за облака)</option><option value="viewer">только просмотр (ничего не отправляет в облако и в Telegram)</option></select></p>`;
  $('shSync').onclick = () => { status = 'Синхронизирую…'; draw(); sync(true); };
  const sel = $('shRole'); sel.value = role();
  sel.onchange = () => { if (sel.value === 'viewer') { meta.dirty = {}; saveMeta(); } localStorage.setItem('dev_role', sel.value); location.reload(); };
}
function mount() {
  const lg = $('lgBox');
  if (lg && !$('shBox')) {
    const b = document.createElement('div'); b.id = 'shBox';
    lg.after(b); draw();
    const out = $('lgOut');
    if (out) out.addEventListener('click', () => { sessionStorage.removeItem('cloud_tok'); localStorage.removeItem('cloud_tok'); }, true);
  }
  hookAccount();
}

// Смена пароля и удаление аккаунта доходят до сервера: иначе пароль в облаке расходился бы с локальным, а данные оставались бы в таблице.
async function localHash(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const h = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, key, 256));
  return { s: b64(salt), h: b64(h), i: 150000 };
}
async function changePw(e) {
  if (!active()) return;
  e.stopImmediatePropagation(); e.preventDefault();
  const msg = (t) => { const m = $('lgMsg'); if (m) m.textContent = t; };
  const old = prompt('Текущий пароль:'); if (old == null) return;
  const nw = prompt('Новый пароль (от 6 символов):'); if (!nw || nw.length < 6) { msg('Пароль не изменён: нужно не менее 6 символов.'); return; }
  try {
    const t = await deriveToken(profile, old), t2 = await deriveToken(profile, nw);
    await call({ a: 'pw', n: profile, t, t2 }, 25000);
    const all = accounts(); all[profile] = { ...all[profile], ...(await localHash(nw)) }; localStorage.setItem('auth_accounts', JSON.stringify(all));
    sessionStorage.setItem('cloud_tok', t2); if (localStorage.getItem('cloud_tok')) localStorage.setItem('cloud_tok', t2);
    msg('Пароль изменён на этом устройстве и в облаке. На других устройствах войдите заново с новым паролем.');
  } catch (er) { msg(er.code === 'auth' ? 'Текущий пароль неверный.' : 'Пароль не изменён: ' + er.message); }
}
async function dropAccount(e) {
  if (!active()) return;
  e.stopImmediatePropagation(); e.preventDefault();
  const msg = (t) => { const m = $('lgMsg'); if (m) m.textContent = t; };
  const pw = prompt('Чтобы удалить аккаунт «' + profile + '» и все его данные в облаке и на этом устройстве, введите пароль:'); if (!pw) return;
  let t;
  try { t = await deriveToken(profile, pw); await call({ a: 'chk', n: profile, t }, 25000); } catch (er) { msg(er.code === 'auth' ? 'Пароль неверный.' : 'Не удалось проверить пароль: ' + er.message); return; }
  if (!confirm('Удалить аккаунт и его данные в облаке и на этом устройстве безвозвратно?')) return;
  try { await call({ a: 'drop', n: profile, t }, 40000); } catch (er) { msg('Облако не ответило, аккаунт не удалён: ' + er.message); return; }
  const st = raw(); rawKeys().filter((k) => k.startsWith('u:' + profile + ':') || k === MK).forEach((k) => st.rm(k)); st.done();
  const all = accounts(); delete all[profile]; localStorage.setItem('auth_accounts', JSON.stringify(all));
  sessionStorage.removeItem('auth_session'); localStorage.removeItem('auth_session'); sessionStorage.removeItem('cloud_tok'); localStorage.removeItem('cloud_tok');
  localStorage.setItem('ig_user', ''); location.reload();
}
function hookAccount() {
  const pw = $('lgPw'), del = $('lgDel');
  if (pw && !pw.__cloud) { pw.__cloud = true; pw.addEventListener('click', changePw, true); }
  if (del && !del.__cloud) { del.__cloud = true; del.addEventListener('click', dropAccount, true); }
}

function hookGate() {
  const go = $('gGo');
  if (!go || go.__cloud) return;
  go.__cloud = true;
  const note = document.querySelector('#gate .note');
  if (note) note.textContent = 'Данные сохраняются в Google Таблице и доступны на других устройствах по тому же имени и паролю. Пароль защищает вход, а владелец таблицы технически может видеть записи.';
  const msgEl = $('gMsg');
  if (msgEl && !$('gBar')) { const bar = document.createElement('div'); bar.id = 'gBar'; bar.className = 'bar2'; bar.hidden = true; bar.innerHTML = '<i style="width:0"></i>'; msgEl.before(bar); }
  go.addEventListener('click', async (e) => {
    if (go.__pass) { go.__pass = false; return; }
    e.stopImmediatePropagation(); e.preventDefault();
    const name = $('gName').value.trim().replace(/\s+/g, ' '), pw = $('gPw').value, up = document.querySelector('#gTab .on').dataset.m === 'up', msg = (t) => { $('gMsg').textContent = t; };
    const pass = () => { go.__pass = true; go.disabled = false; go.click(); };
    if (!name || pw.length < 6 || (up && pw !== $('gPw2').value)) { pass(); return; }
    go.disabled = true;
    let sec = 0;
    const bar = $('gBar');
    const tick = () => { msg('Связываюсь с таблицей… ' + sec + ' с' + (sec > 6 ? '. Таблица отвечает медленно, это бывает при плохой связи' : '')); if (bar) { bar.hidden = false; bar.firstChild.style.width = Math.min(95, (sec / 40) * 100) + '%'; } sec++; };
    tick(); const iv = setInterval(tick, 1000);
    const attempt = async (b) => { try { return await call(b, 15000); } catch (er) { if (er.code !== 'net') throw er; msg('Первая попытка не удалась, пробую ещё раз…'); return await call(b, 20000); } };
    try {
      const t = await deriveToken(name, pw), all = accounts(), local = Object.keys(all).find((k) => k.toLowerCase() === name.toLowerCase());
      if (up) {
        if (!local) await attempt({ a: 'reg', n: name, t });
      } else if (!local) {
        try { await attempt({ a: 'chk', n: name, t }); } catch (er) { if (er.code === 'bad') await attempt({ a: 'load', n: name, t }); else throw er; }
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
        const h = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, key, 256));
        all[name] = { s: b64(salt), h: b64(h), i: 150000, c: Date.now() };
        localStorage.setItem('auth_accounts', JSON.stringify(all));
      } else {
        // Аккаунт уже есть на устройстве: сверяем пароль с облаком, чтобы смена пароля на другом устройстве не оставила здесь молчаливый обрыв синхронизации.
        try { await attempt({ a: 'chk', n: name, t }); } catch (er) { if (er.code === 'auth') throw er; }
      }
      sessionStorage.setItem('cloud_tok', t);
      if ($('gRem').checked) localStorage.setItem('cloud_tok', t); else localStorage.removeItem('cloud_tok');
      clearInterval(iv); if (bar) bar.hidden = true;
      pass();
    } catch (err) {
      clearInterval(iv); if (bar) bar.hidden = true;
      go.disabled = false;
      msg(err.code === 'auth' && up ? 'Это имя уже занято в облаке с другим паролем.' : err.code === 'auth' ? 'Неверное имя или пароль (проверено в таблице). Если вы меняли пароль на другом устройстве, введите новый.' : err.code === 'net' ? 'Нет связи с таблицей: ' + err.message + '. Нажмите «Войти» ещё раз или смените сеть (Wi‑Fi, мобильный интернет, VPN).' : err.message);
    }
  }, true);
}

(async () => {
  try { cfg = await fetch('config/sheets.json', { cache: 'no-store' }).then((r) => r.json()); } catch { cfg = null; }
  if (!cfg || !cfg.url) cfg = null;
  if (cfg && cfg.epoch) { const plan = guardPlan(cfg.epoch); if (plan.action === 'ask') { askReset(cfg.epoch, plan.count); return; } }
  new MutationObserver(() => { mount(); if (cfg) hookGate(); }).observe(document.body, { childList: true, subtree: true });
  mount(); if (cfg) hookGate();
  if (active()) { sync(); setInterval(ping, 25000); }
  document.addEventListener('visibilitychange', () => { if (!active()) return; if (document.hidden) { if (mayPush(role()) && Object.keys(meta.dirty).length) sync(); } else sync(); });
  window.addEventListener('online', () => { if (active()) sync(); });
})();
