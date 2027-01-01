// Новости по облигациям в карточке брокера (кабинет): для каждой облигации определяется эмитент (Мосбиржа), в ленте новостей ищутся заголовки за последние дни,
// ставится признак риска (дефолт, реструктуризация, снижение рейтинга), по кнопке или по расписанию модель дописывает короткий отчёт, а важное уходит в Telegram.
// Автопоиск идёт, пока страница открыта (как и остальное на статическом сайте); постоянное наблюдение круглосуточно делает программа на ПК (scripts/bond-watch.mjs).
// Модель: бесплатные модели OpenRouter и тот же ключ, что у «Новостей ИИ» (хранится только на устройстве). Telegram: токен и чат из блока «Telegram» автоторговли. Отчёт пишется только по заголовкам, без догадок.
// Подключается через реестр модулей кабинета (cabplug.js).
import { register } from './cabplug.js';
import { store } from './ledgerstore.js';
import { getJson } from './data/net.js';
import { DEFAULTS, isFree, utcDay } from './engine/newsscore.js';
import { validToken, validChat } from './engine/tgmsg.js';
import { issuerAliases, matchItems, worst, reportMessages, cleanReport, plainReport, telegramText, freshItems, LEVEL_TEXT } from './engine/bondnews.js';

const ISS = 'https://iss.moex.com/iss';
const rd = (k, d = null) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* нет места */ } };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
const CFG = { auto: true, everyH: 3, tg: true, llm: true, days: 14, minLevel: 'warning' };
const cfg = () => ({ ...CFG, ...rd('bn_cfg', {}) });
const fmtAt = (ms) => (ms ? new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const day = (d) => (d ? new Date(d * 1000).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) : '');

let running = false, ctxRef = null, feedP = null, feedT = 0, note = '';
const redraw = () => { try { if (ctxRef && ctxRef.rerender) ctxRef.rerender(); else window.dispatchEvent(new Event('ig-ledger')); } catch { /* карточка обновится при следующем открытии */ } };
const say = (t) => { note = t; wr('bn_last', { at: Date.now(), text: t }); };

// Облигации из всех брокеров кабинета без повторов.
function heldBonds() {
  const out = new Map();
  try { for (const b of store.read().brokers || []) for (const [secid, p] of Object.entries(b.bonds || {})) if (!out.has(secid)) out.set(secid, { secid, name: (p && p.name) || secid }); } catch { /* кабинет ещё не загружен */ }
  return [...out.values()];
}

async function loadFeed() {
  if (feedP && Date.now() - feedT < 10 * 60e3) return feedP;
  feedT = Date.now();
  feedP = (async () => {
    const c = await fetch('config/sheets.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!c || !c.url) throw new Error('Google Таблица с лентой новостей не подключена');
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
    try {
      const j = await fetch(`${c.url}?a=pub&k=news`, { redirect: 'follow', signal: ctl.signal }).then((r) => r.json());
      if (!j || !j.ok) throw new Error((j && j.err) || 'лента не ответила');
      return j.items || [];
    } catch (e) { throw new Error(e.name === 'AbortError' ? 'лента не ответила за 20 с' : e.message || 'лента недоступна'); } finally { clearTimeout(t); }
  })();
  feedP.catch(() => { feedP = null; });
  return feedP;
}

// Эмитент выпуска по данным Мосбиржи; ответ запоминается на месяц.
async function issuerOf(secid) {
  const cache = rd('bn_iss', {}), hit = cache[secid];
  if (hit && hit.title && Date.now() - hit.at < 30 * 864e5) return hit.title;
  try {
    const js = await getJson(`${ISS}/securities.json?q=${encodeURIComponent(secid)}&iss.meta=off&iss.only=securities&securities.columns=secid,shortname,name,emitent_title`, { validate: (j) => !!j && typeof j === 'object' });
    const t = js.securities, rows = t && t.data ? t.data.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]]))) : [];
    const row = rows.find((r) => String(r.secid).toUpperCase() === secid.toUpperCase());
    const title = row ? row.emitent_title || row.name || '' : '';
    if (title) { cache[secid] = { title, at: Date.now() }; wr('bn_iss', cache); }
    return title;
  } catch { return (hit && hit.title) || ''; }
}
const shortIssuer = (t) => String(t || '').replace(/[«»"]/g, '').replace(/^(публичное|непубличное|закрытое|открытое)?\s*акционерное общество\s*/i, '').replace(/^общество с ограниченной ответственностью\s*/i, '').slice(0, 60);

// Модель: бесплатные модели OpenRouter, тот же ключ и суточный счётчик запросов, что у «Новостей ИИ».
const apiKey = () => localStorage.getItem('ig_na_key') || localStorage.getItem('na_key') || '';
const usage = () => { const u = rd('na_usage', null), d = utcDay(Date.now()); return u && u.day === d ? u : { day: d, used: 0 }; };
const canAsk = () => { const limit = (rd('na_cfg', {}) || {}).daily || DEFAULTS.daily; return usage().used < limit - 5; };
async function askModel(messages) {
  const key = apiKey();
  if (!key) throw new Error('нет ключа OpenRouter (блок «Новости ИИ»)');
  if (!canAsk()) throw new Error('суточный лимит запросов к модели почти исчерпан');
  const ok = rd('na_ok', []), models = (ok.length ? ok : DEFAULTS.models).filter(isFree).slice(0, 3);
  let last = 'нет моделей';
  for (const model of models) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 60000);
    try {
      const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', signal: ctl.signal,
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'HTTP-Referer': location.origin, 'X-Title': 'InvestGlass' },
        body: JSON.stringify({ model, messages, temperature: 0, max_tokens: 700 }),
      });
      const u = usage(); u.used++; wr('na_usage', u);
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error((j.error && (j.error.message || j.error.code)) || 'HTTP ' + r.status);
      const msg = j.choices && j.choices[0] && j.choices[0].message, c = msg && msg.content;
      const text = cleanReport(Array.isArray(c) ? c.map((x) => x.text || '').join('') : String(c || ''));
      if (!text) throw new Error('пустой ответ');
      return text;
    } catch (e) { last = model + ': ' + (e.name === 'AbortError' ? 'модель не ответила за 60 с' : e.message); } finally { clearTimeout(t); }
  }
  throw new Error(last);
}

// Telegram: токен и чат из блока «Telegram». При сбое связи сообщение кладётся в очередь tgnotify (уходит при появлении связи, если уведомления включены).
async function tgSend(text) {
  const c = rd('tg_cfg') || rd('ig_tg') || {};
  if (!validToken(c.token || '') || !validChat(c.chat || '')) return { ok: false, why: 'Telegram не настроен: токен и чат задаются в блоке «Telegram» в автоторговле' };
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${String(c.token).trim()}/sendMessage`, { method: 'POST', body: new URLSearchParams({ chat_id: String(c.chat).trim(), text: text.slice(0, 4000), disable_web_page_preview: 'true' }), signal: ctl.signal });
    const j = await r.json().catch(() => null);
    if (j && j.ok) return { ok: true };
    if (r.status === 429 || r.status >= 500) throw new Error('Telegram временно недоступен (' + r.status + ')');
    return { ok: false, why: (j && j.description) || 'Telegram ответил ошибкой ' + r.status };
  } catch (e) {
    try { const q = rd('tgn_queue', []); q.push({ text, at: Date.now() }); wr('tgn_queue', q.slice(-30)); } catch { /* нет места */ }
    return { ok: false, queued: true, why: (e.name === 'AbortError' ? 'Telegram не ответил за 15 с' : e.message || 'api.telegram.org не открывается из этой сети') + ': сообщение в очереди' };
  } finally { clearTimeout(t); }
}

const remember = (urls) => { const s = rd('bn_seen', []) || []; wr('bn_seen', [...new Set([...s, ...urls])].slice(-600)); };

async function run({ manual = false } = {}) {
  if (running) return;
  running = true; say('Ищу новости по облигациям…'); redraw();
  try {
    const bonds = heldBonds();
    if (!bonds.length) { say('В кабинете нет облигаций.'); return; }
    const c = cfg(), feed = await loadFeed(), now = Date.now(), firstRun = rd('bn_seen', null) === null, seen = new Set(rd('bn_seen', []) || []), res = rd('bn_res', {}) || {}, entries = [];
    for (const b of bonds) {
      const title = await issuerOf(b.secid), aliases = issuerAliases(title, b.name), items = matchItems(feed, aliases, { now, days: c.days }), level = worst(items);
      res[b.secid] = { name: b.name, issuer: shortIssuer(title), aliases, items: items.slice(0, 6), total: items.length, level, at: now, ai: (res[b.secid] || {}).ai || '' };
      const fresh = freshItems(items, seen, c.minLevel);
      if (fresh.length) entries.push({ secid: b.secid, name: b.name, issuer: res[b.secid].issuer, level: worst(fresh), items: fresh, ai: '' });
    }
    wr('bn_res', res);
    const withNews = bonds.filter((b) => res[b.secid].total).length, risky = bonds.filter((b) => res[b.secid].level === 'critical' || res[b.secid].level === 'warning').length;
    let tail = '';
    if (firstRun && !manual) { remember(entries.flatMap((e) => e.items.map((x) => x.u || x.t))); tail = entries.length ? ` Первый запуск: ${entries.length} имеющихся заголовков с признаками риска запомнены, в Telegram придут только новые.` : ''; }
    else if (entries.length) {
      if (c.llm && apiKey()) {
        for (const e of entries.slice(0, 3)) { try { e.ai = await askModel(reportMessages(e, e.items)); res[e.secid].ai = e.ai; } catch (er) { tail += ` Отчёт модели по «${e.name}» не получен: ${er.message}.`; } }
        wr('bn_res', res);
      }
      if (c.tg) {
        const r = await tgSend(telegramText(entries, { at: now }));
        if (r.ok || r.queued) remember(entries.flatMap((e) => e.items.map((x) => x.u || x.t)));
        tail += r.ok ? ` В Telegram отправлено по ${entries.length} обл.` : ` Telegram: ${r.why}.`;
      } else tail += ' Telegram выключен: новые заголовки видны только здесь.';
    }
    say(`Проверено ${bonds.length} обл., есть заголовки по ${withNews}, с признаками риска ${risky}.${tail}`);
  } catch (e) { say('Ошибка поиска: ' + (e.message || e)); } finally { running = false; redraw(); }
}

// Отчёт по одной облигации: модель, если есть ключ, иначе перечень заголовков.
async function report(secid, toTelegram) {
  const res = rd('bn_res', {}) || {}, r = res[secid];
  if (!r) return;
  running = true; redraw();
  try {
    const c = cfg(), e = { secid, name: r.name, issuer: r.issuer, level: r.level, items: r.items, ai: r.ai || '' };
    if (!toTelegram || !e.ai) {
      if (!r.items.length) { e.ai = ''; say(`По «${r.name}» заголовков нет.`); }
      else if (c.llm && apiKey()) { try { e.ai = await askModel(reportMessages(e, e.items)); say(`Отчёт по «${r.name}» готов.`); } catch (er) { e.ai = ''; say(`Отчёт модели по «${r.name}» не получен (${er.message}), показаны заголовки.`); } }
      else say(`Ключ OpenRouter не задан: по «${r.name}» показаны заголовки без отчёта модели.`);
      res[secid].ai = e.ai; wr('bn_res', res);
    }
    if (toTelegram) { const s = await tgSend(telegramText([e], { at: Date.now() })); say(s.ok ? `Отчёт по «${r.name}» отправлен в Telegram.` : `Telegram: ${s.why}.`); }
  } finally { running = false; redraw(); }
}

const BADGE = { critical: '<b style="color:#A94841">● критично</b>', warning: '<b style="color:#B7791F">● внимание</b>', info: '<b style="color:#3F6E9A">● инфо</b>' };
function brokerHtml(b, c) {
  ctxRef = c;
  const ids = Object.keys(b.bonds || {});
  if (!ids.length) return '';
  const cf = cfg(), res = rd('bn_res', {}) || {}, last = rd('bn_last', null), hasKey = !!apiKey();
  const rows = ids.map((id) => {
    const r = res[id], name = (b.bonds[id] && b.bonds[id].name) || id;
    if (!r) return `<tr><td>${esc(name)}</td><td colspan="3" class="hint">ещё не проверялась</td></tr>`;
    const links = r.items.slice(0, 3).map((x) => `<div class="hint">${esc(day(x.d))} ${safeUrl(x.u) ? `<a href="${esc(x.u)}" target="_blank" rel="noopener noreferrer">${esc(x.t)}</a>` : esc(x.t)}${x.level ? ` · ${esc(LEVEL_TEXT[x.level])}` : ''}</div>`).join('');
    const ai = r.ai ? `<div style="margin-top:4px;white-space:pre-line">${esc(r.ai)}</div>` : '';
    return `<tr><td>${esc(name)}<br><small class="hint">${esc(r.issuer || 'эмитент не определён')}</small></td><td>${r.level ? BADGE[r.level] : '<span class="hint">нет признаков</span>'}</td><td>${r.total}</td><td>${links || '<span class="hint">заголовков нет</span>'}${ai}<div class="row" style="margin-top:4px"><button class="mini bnRep" data-id="${esc(id)}" type="button"${running || !r.total ? ' disabled' : ''}>Отчёт</button><button class="mini bnSend" data-id="${esc(id)}" type="button"${running || !r.total ? ' disabled' : ''}>В Telegram</button></div></td></tr>`;
  }).join('');
  return `<h3 style="margin-top:12px">Новости по облигациям</h3>
  <p class="hint">Для каждой облигации берётся эмитент с Мосбиржи и ищутся заголовки за ${cf.days} дней. Признак риска ставится по словам в заголовке (дефолт, реструктуризация, снижение рейтинга), это не оценка платёжеспособности: прочтите первоисточник.</p>
  <div class="row"><button class="btn sm bnRun" type="button"${running ? ' disabled' : ''}>${running ? 'Ищу…' : 'Искать новости сейчас'}</button></div>
  <div class="row"><label><input type="checkbox" class="bnAuto"${cf.auto ? ' checked' : ''}> Автопоиск каждые</label><select class="bnEvery">${[1, 3, 6, 12].map((h) => `<option value="${h}"${cf.everyH === h ? ' selected' : ''}>${h} ч</option>`).join('')}</select><label><input type="checkbox" class="bnTg"${cf.tg ? ' checked' : ''}> Присылать новое в Telegram</label><label><input type="checkbox" class="bnLlm"${cf.llm ? ' checked' : ''}> Дописывать отчёт моделью</label></div>
  <p class="hint">${hasKey ? 'Ключ OpenRouter задан.' : 'Ключ OpenRouter не задан (блок «Новости ИИ»): отчёт будет перечнем заголовков.'} В Telegram уходят только новые заголовки с признаком «внимание» и выше. Автопоиск работает, пока страница открыта.${last ? ` Последняя проверка ${esc(fmtAt(last.at))}: ${esc(last.text)}` : ''}</p>
  <div class="scroll"><table><tr><th>Облигация</th><th>Риск</th><th>Шт. заг.</th><th>Заголовки и отчёт</th></tr>${rows}</table></div>`;
}
function bind(sec) {
  const on = (sel, fn, ev = 'click') => sec.querySelectorAll(sel).forEach((el) => { el['on' + ev] = () => fn(el); });
  const set = (p) => { wr('bn_cfg', { ...cfg(), ...p }); };
  on('.bnRun', () => { run({ manual: true }); });
  on('.bnAuto', (el) => set({ auto: el.checked }), 'change');
  on('.bnEvery', (el) => set({ everyH: +el.value || 3 }), 'change');
  on('.bnTg', (el) => set({ tg: el.checked }), 'change');
  on('.bnLlm', (el) => set({ llm: el.checked }), 'change');
  on('.bnRep', (el) => { report(el.dataset.id, false); });
  on('.bnSend', (el) => { report(el.dataset.id, true); });
}

register({ id: 'bondnews', brokerHtml, bind, onOpen: (c) => { ctxRef = c; } });

function tick() {
  const c = cfg();
  if (!c.auto || running || !heldBonds().length) return;
  const last = rd('bn_last', null);
  if (last && Date.now() - last.at < c.everyH * 3600e3) return;
  run({ manual: false });
}
if (typeof document !== 'undefined') {
  setInterval(tick, 5 * 60e3); setTimeout(tick, 30000);
  // Модуль загружается позже первой отрисовки кабинета: одно событие обновляет карточку, и блок появляется без ручного переключения вкладок.
  setTimeout(() => { try { window.dispatchEvent(new Event('ig-ledger')); } catch { /* карточка обновится при следующем открытии */ } }, 800);
}

export { run, heldBonds, issuerOf };
