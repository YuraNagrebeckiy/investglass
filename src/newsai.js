// Новости как дополнительный индикатор для входа. После «Общего анализа» для подходящих активов берутся заголовки из общей ленты, а модель через OpenRouter
// оценивает каждый заголовок (от -2 до +2). Запросы идут по расписанию слотов и тратят суточный лимит частями; оценки заголовков запоминаются, повторно не отправляются.
// Только бесплатные модели. Ключ OpenRouter хранится только на этом устройстве (na_key) и в облако не уходит. Остальные данные модуля (na_*) остаются на устройстве. Оценка тона заголовка не прогноз цены.
// Без ключа модуль подмешивает готовые оценки заголовков из data/news-cache.json (их считает задача GitHub Actions news-score).
import { lastRun } from './engine/scan.js';
import { migrateSecrets } from './engine/secrets.js';
import { cachedFor } from './overview.js';
import { HZS } from './engine/watch.js';
import * as moex from './data/moex.js';
import { aliasesFor, matchNews, generalNews } from './engine/newsmatch.js';
import { DEFAULTS, isFree, parseSlots, slotsText, dueSlot, nextSlot, allowance, chunk, hid, buildMessages, parseReply, score, label, verdict, adjusted, utcDay } from './engine/newsscore.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>\"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]));
const rd = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* нет места */ } };
const nf = (x, d = 2) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x);
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x));
const cfg = () => ({ ...DEFAULTS, ...rd('na_cfg', {}), cloud: false, paid: false });
const getKey = () => localStorage.getItem('ig_na_key') || localStorage.getItem('na_key') || '';
function setKey(v) { localStorage.setItem('na_key', v); localStorage.removeItem('ig_na_key'); }
const dropKey = () => { localStorage.removeItem('ig_na_key'); localStorage.removeItem('na_key'); };
const usage = (now = Date.now()) => { const u = rd('na_usage', null); return u && u.day === utcDay(now) ? u : { day: utcDay(now), used: 0 }; };
const addUsage = () => { const u = usage(); u.used++; wr('na_usage', u); };
const keyOf = (r) => r.market + ':' + (r.id || r.name);
const when = (d) => (d ? new Date(d * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
let running = false, failUntil = 0, current = null, feedP = null, feedT = 0, lastCheck = null;

const css = document.createElement('style');
css.textContent = '.na-pos{color:var(--ok,#3F7052)}.na-neg{color:var(--bad,#A94841)}.na-neu{opacity:.7}#naBox{margin:8px 0}#naBox input[type=text],#naBox input[type=password],#naBox input[type=number]{max-width:100%}#naBox .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}.na-li{margin:4px 0;font-size:13px;line-height:1.35}';
document.head.appendChild(css);

export const scores = () => rd('na_scores', {});
export const newsFor = (r) => scores()[keyOf(r)] || null;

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

// Готовые оценки с сервера (задача GitHub Actions): добавляются только те, чтоб нет в локальном кэше.
async function mergeServer(cache) {
  try {
    const j = await fetch('data/news-cache.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
    let n = 0;
    for (const [k, v] of Object.entries((j && j.cache) || {})) if (!cache[k] && v && Number.isFinite(v.s)) { cache[k] = v; n++; }
    return n;
  } catch { return 0; }
}

function candidates() {
  const map = new Map();
  for (const hz of HZS) {
    const c = cachedFor(hz);
    if (!c) continue;
    for (const r of c.results) {
      const k = keyOf(r), rank = (r.consensus || 0) * (r.rr || 1), e = map.get(k);
      if (!e || rank >= e.rank) map.set(k, { k, r, hz, rank });
    }
  }
  return [...map.values()].sort((a, b) => b.rank - a.rank).slice(0, 30);
}
function headlinesFor(feed, c) {
  const reg = moex.registry.get(c.r.id) || {}, al = aliasesFor(c.r, { full: reg.full }), cut = Date.now() - 72 * 3600e3;
  return matchNews(feed, al, 8).filter((x) => !x.d || x.d * 1000 >= cut);
}
function modelChain(c) {
  const ok = rd('na_ok', []), base = ok.length ? ok : c.models;
  return base.filter(isFree);
}

async function callModel(model, messages, key, maxTokens = 4000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 60000);
  try {
    let r;
    try {
      r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', signal: ctl.signal,
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'HTTP-Referer': location.origin, 'X-Title': 'InvestGlass' },
        body: JSON.stringify({ model, messages, temperature: 0, max_tokens: maxTokens }),
      });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      const er = new Error('нет связи с openrouter.ai: сеть, регион или блокировщик не пропускают запрос (в лимит запросов это не засчитано)'); er.net = true; throw er;
    }
    addUsage();
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) { const m = (j.error && (j.error.message || j.error.code)) || 'HTTP ' + r.status; throw new Error(r.status === 429 ? 'лимит провайдера (429): ' + m : r.status === 401 ? 'ключ не принят (401)' : r.status === 403 ? 'доступ закрыт (403): регион, модерация или ограничение ключа. ' + m : r.status === 402 ? 'нужен баланс (402)' : m); }
    const msg = j.choices && j.choices[0] && j.choices[0].message, c = msg && msg.content;
    const text = Array.isArray(c) ? c.map((x) => x.text || '').join('') : String(c || '');
    if (!text.trim()) throw new Error('пустой ответ');
    return text;
  } catch (e) { const er = new Error(e.name === 'AbortError' ? 'модель не ответила за 60 с' : e.message); er.net = !!e.net; throw er; } finally { clearTimeout(t); }
}

function recompute(cands, heads, cache, now, gens = new Set()) {
  const out = rd('na_scores', {});
  for (const c of cands) {
    const hs = heads.get(c.k) || [];
    const items = hs.map((x) => { const e = cache[hid(x)]; return e ? { s: e.s, rel: e.rel, w: e.w, d: x.d, t: x.t, u: x.u } : null; }).filter(Boolean);
    const sc = score(items, now, c.hz);
    out[c.k] = { score: sc ? sc.score : null, n: items.length, total: hs.length, gen: gens.has(c.k), hz: c.hz, at: now, items: items.sort((a, b) => Math.abs(b.s) - Math.abs(a.s)).slice(0, 8) };
  }
  const keys = Object.keys(out);
  if (keys.length > 150) keys.sort((a, b) => (out[a].at || 0) - (out[b].at || 0)).slice(0, keys.length - 150).forEach((k) => delete out[k]);
  wr('na_scores', out);
}

const say = (t) => { wr('na_last', { at: Date.now(), text: t }); };
async function run(slot, manual) {
  if (running) return;
  running = true; draw();
  try {
    const c = cfg(), key = getKey(), now = Date.now();
    const budget = key ? allowance(manual ? 10 : slot.n, usage(now).used, c.daily, c.reserve, manual) : 0;
    if (key && budget <= 0) { say('Суточный лимит запросов исчерпан (сутки считаются по UTC).'); if (!manual && slot) markDone(slot.key); return; }
    const cands = candidates();
    if (!cands.length) { say('Нет результатов «Общего анализа»: запустите просмотр, новости берутся только для подходящих активов.'); return; }
    const feed = await loadFeed(), heads = new Map(), cache = rd('na_cache', {}), need = [];
    const fromServer = await mergeServer(cache);
    const recent = feed.filter((x) => x && x.d && x.d * 1000 >= now - 72 * 3600e3);
    const gens = new Set();
    for (const cd of cands) {
      let hs = headlinesFor(feed, cd);
      if (!hs.length) { hs = generalNews(feed, cd.r.market, 3).filter((x) => !x.d || x.d * 1000 >= now - 72 * 3600e3); if (hs.length) gens.add(cd.k); }
      heads.set(cd.k, hs);
      const fresh = hs.filter((x) => !cache[hid(x)]);
      if (fresh.length) need.push({ k: cd.k, name: cd.r.name, market: cd.r.market, h: fresh });
    }
    let reqs = 0, ok = 0, lastErr = '', netDown = false;
    for (const batch of chunk(need, 8)) {
      if (reqs >= budget) break;
      for (const model of modelChain(c)) {
        if (reqs >= budget) break;
        reqs++;
        try {
          const parsed = parseReply(await callModel(model, buildMessages(batch, now), key), batch);
          if (!parsed) throw new Error('ответ не в формате JSON');
          for (const [k, rows] of parsed) { const a = batch.find((x) => x.k === k); for (const r of rows) cache[hid(a.h[r.i])] = { s: r.s, rel: r.rel, w: r.w, at: now }; }
          ok++; break;
        } catch (e) { lastErr = model + ': ' + e.message; if (e.net) { netDown = true; break; } }
      }
      if (netDown) break;
    }
    const ck = Object.keys(cache);
    if (ck.length > 2500) ck.sort((a, b) => (cache[a].at || 0) - (cache[b].at || 0)).slice(0, ck.length - 2500).forEach((k) => delete cache[k]);
    wr('na_cache', cache);
    recompute(cands, heads, cache, now, gens);
    const own = cands.filter((cd) => (heads.get(cd.k) || []).length && !gens.has(cd.k)).length, feedInfo = `лента: ${feed.length} заголовков, за 72 часа ${recent.length}`;
    if (need.length && !ok && key) { failUntil = Date.now() + 10 * 60e3; say(`Оценить заголовки не удалось: ${lastErr}. ${feedInfo}.`); }
    else {
      if (slot && !manual) markDone(slot.key);
      say(`Готово: активов ${cands.length}, со своими заголовками ${own}, с общими новостями рынка ${gens.size}, запросов ${reqs}${need.length && key ? `, новых пачек оценено ${ok} из ${chunk(need, 8).length}` : ', новых заголовков нет'}.${key ? '' : ` Без ключа: оценки с сервера, добавлено ${fromServer}, без оценки осталось ${need.length}.`}${lastErr ? ' Были сбои: ' + lastErr : ''} ${feedInfo}.`);
    }
    window.dispatchEvent(new CustomEvent('ig-news-scores'));
  } catch (e) { failUntil = Date.now() + 10 * 60e3; say('Ошибка: ' + e.message); } finally { running = false; draw(); redo(); }
}
const markDone = (key) => { const d = rd('na_done', []); d.push(key); wr('na_done', d.slice(-12)); };

async function checkModels() {
  const c = cfg(), key = getKey();
  if (!key) { lastCheck = [{ id: '', ok: false, msg: 'Нет ключа.' }]; draw(); return; }
  const list = c.models.filter(isFree).slice(0, 3), res = [];
  running = true; draw();
  let reach = null;
  try { const r = await fetch('https://openrouter.ai/api/v1/models'); reach = r.ok ? { id: 'openrouter.ai', ok: true, msg: 'сервер доступен из этой сети' } : { id: 'openrouter.ai', ok: false, msg: 'сервер ответил кодом ' + r.status }; } catch { reach = { id: 'openrouter.ai', ok: false, msg: 'сервер не открывается из этой сети (регион, провайдер, VPN или блокировщик)' }; }
  res.push(reach);
  for (const id of reach.ok ? list : []) {
    try { const t = await callModel(id, [{ role: 'user', content: 'Верни только JSON {\"ok\":true}' }], key, 800); res.push({ id, ok: /\"ok\"\s*:\s*true/i.test(t), msg: /\"ok\"/i.test(t) ? 'работает' : 'ответ не по формату' }); } catch (e) { res.push({ id, ok: false, msg: e.message }); }
  }
  running = false;
  const good = res.filter((x) => x.ok && x.id !== 'openrouter.ai').map((x) => x.id);
  wr('na_ok', good); lastCheck = res; draw();
}

function nextText(c) {
  const n = nextSlot(Date.now(), c.slots);
  return n ? `${n.tomorrow ? 'завтра ' : ''}${n.t} МСК (до ${n.n} запросов)` : '—';
}
function draw() {
  const box = $('naBox');
  if (!box) return;
  const c = cfg(), u = usage(), last = rd('na_last', null), ok = rd('na_ok', []);
  box.innerHTML = `<details><summary><b>Новости ИИ</b> <span class=\"hint\">индикатор для входа: ${c.enabled ? (getKey() ? 'включён' : 'включён, оценки с сервера') : 'выключен'}, запросов сегодня ${u.used} из ${c.daily}</span></summary>
  <p class=\"hint\">Для активов из этого списка берутся заголовки ленты, модель оценивает каждый от −2 до +2. Это тон заголовка, а не прогноз цены: новости подтверждают или предупреждают, вход сами не создают. Используются только бесплатные модели. Ключ хранится только на этом устройстве. Без ключа подтягиваются готовые оценки с сервера.</p>
  <div class=\"row\"><input type=\"password\" id=\"naKey\" placeholder=\"Ключ OpenRouter (sk-or-…)\" autocomplete=\"off\" value=\"${getKey() ? '••••••••' : ''}\"><button class=\"mini\" id=\"naSave\">Сохранить ключ</button><button class=\"mini\" id=\"naClear\">Удалить ключ</button></div>
  <div class=\"row\"><label><input type=\"checkbox\" id=\"naEn\"${c.enabled ? ' checked' : ''}> Обновлять по расписанию</label><label><input type=\"checkbox\" id=\"naHide\"${c.hideAgainst ? ' checked' : ''}> Скрывать, где новости против</label></div>
  <div class=\"row\"><label>Слоты по Москве (время:запросов) <input type=\"text\" id=\"naSlots\" value=\"${esc(slotsText(c.slots))}\" size=\"38\"></label></div>
  <div class=\"row\"><label>Лимит в сутки <input type=\"number\" id=\"naDaily\" value=\"${c.daily}\" min=\"5\" max=\"1000\" style=\"width:90px\"></label><label>Резерв для ручных <input type=\"number\" id=\"naRes\" value=\"${c.reserve}\" min=\"0\" max=\"200\" style=\"width:80px\"></label><button class=\"mini\" id=\"naApply\">Применить</button></div>
  <div class=\"row\"><button class=\"btn sm\" id=\"naNow\"${running ? ' disabled' : ''}>Обновить новости сейчас</button><button class=\"btn sm ghost\" id=\"naCheck\"${running ? ' disabled' : ''}>Проверить модели</button></div>
  <p class=\"hint\">Следующий слот: ${esc(nextText(c))}. Слот срабатывает, когда страница открыта; если вы открыли её позже, выполняется последний пропущенный. Модели: ${esc((ok.length ? ok : c.models.filter(isFree)).join(' → '))}${ok.length ? ' (проверены)' : ' (не проверены)'}.</p>
  ${lastCheck ? `<ul>${lastCheck.map((x) => `<li class=\"na-li ${x.ok ? 'na-pos' : 'na-neg'}\">${esc(x.id)}: ${esc(x.msg)}</li>`).join('')}</ul><p class=\"hint\">Проверка тратит по одному запросу на модель.</p>` : ''}
  ${running ? '<p class=\"hint\">Идёт работа с моделью…</p>' : last ? `<p class=\"hint\">Последний запуск ${new Date(last.at).toLocaleTimeString('ru-RU', { timeStyle: 'short' })}: ${esc(last.text)}</p>` : ''}</details>`;
  const q = (id) => $(id);
  q('naSave').onclick = () => { const v = q('naKey').value.trim(); if (v && !/^•+$/.test(v)) { setKey(v); wr('na_ok', []); lastCheck = null; } draw(); };
  q('naClear').onclick = () => { dropKey(); wr('na_ok', []); draw(); };
  q('naApply').onclick = () => {
    const s = parseSlots(q('naSlots').value);
    wr('na_cfg', { ...cfg(), enabled: q('naEn').checked, hideAgainst: q('naHide').checked, slots: s.length ? s : DEFAULTS.slots, daily: Math.max(5, +q('naDaily').value || 50), reserve: Math.max(0, +q('naRes').value || 0) });
    wr('na_ok', []); draw(); redo();
  };
  q('naNow').onclick = () => run(null, true);
  q('naCheck').onclick = checkModels;
}

// Колонка «Новости» в таблице «Общего анализа» и блок в карточке актива.
function decorate() {
  const t = $('ogT');
  if (!t || t.dataset.na) return;
  t.dataset.na = '1';
  const all = scores(), c = cfg();
  t.rows[0].insertAdjacentHTML('beforeend', '<th>Новости</th>');
  let hidden = 0;
  [...t.rows].slice(1).forEach((tr) => {
    const r = lastRun.results[+tr.dataset.i];
    if (!r) { tr.insertAdjacentHTML('beforeend', '<td>—</td>'); return; }
    const s = all[keyOf(r)], v = s ? verdict(r.dir, s.score) : 'none';
    let cell = '<span class=\"hint\">нет</span>';
    if (s && s.score != null) {
      const cls = 'na-' + label(s.score), mark = v === 'against' ? ' <b class=\"na-neg\">против</b>' : v === 'confirm' ? ' <b class=\"na-pos\">подтв.</b>' : '';
      cell = `<span class=\"${cls}\" title=\"${esc(s.items.slice(0, 3).map((x) => sg(x.s) + ' ' + x.t).join('\n'))}\">${s.score > 0 ? '▲' : s.score < 0 ? '▼' : '●'} ${sg(s.score)}</span>${s.gen ? ' <small class=\"hint\">рынок</small>' : ''}${mark}`;
    } else if (s && s.total === 0) cell = '<span class=\"hint\" title=\"По активу нет заголовков в ленте\">нет заголовков</span>';
    tr.insertAdjacentHTML('beforeend', `<td>${cell}</td>`);
    if (c.hideAgainst && v === 'against') { tr.style.display = 'none'; hidden++; }
  });
  if (hidden) t.insertAdjacentHTML('afterend', `<p class=\"hint na-hid\">Скрыто активов, где новости против направления: ${hidden}.</p>`);
}
function redo() {
  const t = $('ogT');
  if (t && t.dataset.na) {
    [...t.rows].forEach((tr) => { if (tr.lastElementChild) tr.lastElementChild.remove(); tr.style.display = ''; });
    delete t.dataset.na;
    const p = t.nextElementSibling; if (p && p.classList.contains('na-hid')) p.remove();
  }
  decorate();
}
function cardBlock(card) {
  const r = current;
  if (!r || $('naCard')) return;
  const s = newsFor(r), c = cfg(), div = document.createElement('div');
  div.id = 'naCard';
  const base = r.consensus * 100;
  let inner;
  if (s && s.score != null) {
    const v = verdict(r.dir, s.score), vt = { confirm: 'новости подтверждают направление', against: 'новости против направления', neutral: 'новости не дают чёткого сигнала', none: '' }[v];
    inner = `<p><b class=\"na-${label(s.score)}\">${s.score > 0 ? '▲' : s.score < 0 ? '▼' : '●'} ${sg(s.score)}</b> по ${s.n} из ${s.total} заголовков${s.gen ? ' (своих заголовков нет, оценены общие новости рынка, вес ниже)' : ''}: ${esc(vt)}. Уверенность с учётом новостей: <b>${nf(adjusted(base, r.dir, s.score), 0)} %</b> (без новостей ${nf(base, 0)} %).</p>`
      + `<ul>${s.items.map((x) => `<li class=\"na-li\"><b class=\"${x.s > 0 ? 'na-pos' : x.s < 0 ? 'na-neg' : 'na-neu'}\">${sg(x.s)}</b> <a href=\"${esc(x.u)}\" target=\"_blank\" rel=\"noopener noreferrer\">${esc(x.t)}</a> <small class=\"hint\">${esc({ asset: 'про актив', sector: 'про отрасль', macro: 'про рынок' }[x.rel] || '')}${x.w ? ': ' + esc(x.w) : ''}${x.d ? ', ' + when(x.d) : ''}</small></li>`).join('')}</ul>`;
  } else if (s && s.total === 0) inner = '<p class=\"hint\">В ленте нет заголовков по этому активу и общих новостей рынка, оценки нет.</p>';
  else inner = `<p class=\"hint\">Оценки пока нет. Следующий слот: ${esc(nextText(c))}, или нажмите «Обновить новости сейчас» в блоке «Новости ИИ».</p>`;
  div.innerHTML = `<h3>Новости ИИ</h3>${inner}<p class=\"hint\">Оценка тона заголовков моделью, не прогноз цены: прочтите источник.</p>`;
  const tn = card.querySelector('#tnBox');
  if (tn) tn.after(div); else card.appendChild(div);
}
function mountBox() {
  const og = $('ogOv');
  if (!og) return;
  if (!$('naBox')) { const anchor = $('ogDir'); if (anchor) { const b = document.createElement('div'); b.id = 'naBox'; anchor.after(b); draw(); } }
  decorate();
  const card = og.querySelector('#ogD .card-og');
  if (card && current && !card.dataset.na) { card.dataset.na = '1'; cardBlock(card); }
}
let queued = false;
const schedule = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; try { mountBox(); } catch { /* интерфейс обновится при следующем изменении */ } }); };

function tick() {
  const c = cfg();
  if (!c.enabled || running || document.hidden || Date.now() < failUntil) return;
  const s = dueSlot(Date.now(), c.slots, rd('na_done', []));
  if (s) run(s, false);
}
if (typeof document !== 'undefined') {
  migrateSecrets(localStorage);
  document.addEventListener('click', (e) => {
    const tr = e.target && e.target.closest ? e.target.closest('#ogT tr[data-i]') : null;
    if (tr) current = lastRun.results[+tr.dataset.i] || null;
  }, true);
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('ig-news-scores', schedule);
  setInterval(tick, 60000);
  setTimeout(tick, 25000);
}
