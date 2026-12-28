import { pcBase, describeUpdate, applySummary } from './engine/pcupdate.js';

const $ = (id) => document.getElementById(id);
const css = document.createElement('style');
css.textContent = '#cfgRefresh .row{margin:6px 0}#cfgRfMsg{min-height:20px}#pcUpd ul{margin:8px 0;padding-left:20px;max-height:40vh;overflow:auto}#pcUpd .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}';
document.head.appendChild(css);

const LIT = /['"`](\.{1,2}\/[\w./-]+\.(?:js|css|json|svg))['"`]/g;
const ATTR = /(?:src|href)=["']([^"':#?]+\.(?:js|css|svg|webmanifest))["']/g;

async function crawl(onP) {
  const base = location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '');
  const queue = ['index.html', 'styles.css', 'layout.css', 'ui.css', 'sw.js'].map((p) => new URL(p, base).href);
  const seen = new Set(queue);
  let done = 0, failed = 0;
  const one = async (u) => {
    try {
      const r = await fetch(u, { cache: 'reload' });
      if (!r.ok) { if (!/ui\.css|layout\.css|sw\.js/.test(u)) failed++; return; }
      done++;
      if (/\.(js|html)$|\/$/.test(u.split('?')[0]) || u === new URL('index.html', base).href) {
        const t = await r.text(), found = [];
        for (const m of t.matchAll(LIT)) found.push(m[1]);
        if (u.endsWith('.html')) for (const m of t.matchAll(ATTR)) found.push(m[1]);
        for (const f of found) {
          let n; try { n = new URL(f, u); } catch { continue; }
          if (n.origin !== location.origin || !n.href.startsWith(base) || /\/data\//.test(n.pathname)) continue;
          n.search = ''; n.hash = '';
          if (!seen.has(n.href)) { seen.add(n.href); queue.push(n.href); }
        }
      }
    } catch { failed++; }
    onP(done, seen.size);
  };
  let i = 0;
  const worker = async () => { while (i < queue.length) await one(queue[i++]); };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { done, failed, base };
}

// ---- Обновление ПК-версии (если на этом компьютере запущен сервер InvestGlass PC) ----

async function pcFetch(path, opts = {}, ms = 4000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(pcBase(localStorage) + path, { ...opts, signal: ctl.signal, cache: 'no-store' });
    return await r.json();
  } finally { clearTimeout(t); }
}

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

// Окно подтверждения: версия и что добавилось. Возвращает true, если нажато «Установить».
function askPc(d) {
  return new Promise((resolve) => {
    const g = el('div'); g.id = 'pcUpd';
    g.style.cssText = 'position:fixed;inset:0;z-index:420;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(0,0,0,.6);overflow:auto';
    const p = el('div', undefined, 'panel');
    p.style.cssText = 'max-width:480px;width:100%;background:var(--bg1,#fff);color:inherit;padding:16px;border-radius:14px';
    p.appendChild(el('h2', d.title));
    if (d.important) p.appendChild(el('p', 'В обновлении есть важные изменения. Прочитайте список ниже перед установкой.', 'warn'));
    if (d.version) p.appendChild(el('p', 'Версия: ' + d.version));
    if (d.lines.length) {
      p.appendChild(el('p', 'Что добавилось:'));
      const ul = el('ul');
      d.lines.forEach((s) => ul.appendChild(el('li', s)));
      p.appendChild(ul);
      if (d.extra) p.appendChild(el('p', 'И ещё изменений: ' + d.extra, 'hint'));
    }
    if (d.needsRestart) p.appendChild(el('p', 'После установки ПК-версия перезапустится сама, откроется новое окно.', 'hint'));
    const row = el('div', undefined, 'row');
    const yes = el('button', 'Установить', 'btn sm'), no = el('button', 'Не сейчас', 'btn sm ghost');
    const done = (v) => { g.remove(); resolve(v); };
    yes.onclick = () => done(true); no.onclick = () => done(false);
    row.appendChild(yes); row.appendChild(no); p.appendChild(row); g.appendChild(p);
    document.body.appendChild(g);
  });
}

// После перезапуска ждём, пока сервер ответит (до 45 секунд).
async function waitPc() {
  await new Promise((r) => setTimeout(r, 2500));
  for (let i = 0; i < 42; i++) {
    try { const h = await pcFetch('/api/health', {}, 1500); if (h && h.ok) return true; } catch { /* ещё запускается */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

// Возвращает строку-итог для сообщения. Пустая строка: ПК-сервера нет, работает обычное обновление.
async function pcStep(msg) {
  msg.textContent = 'Проверяю ПК-версию…';
  let c;
  try { c = await pcFetch('/api/update/check', {}, 5000); } catch { return ''; }
  if (!c) return '';
  if (!c.ok) return 'ПК-версия: не удалось проверить обновления (' + (c.message || c.error || 'ошибка') + ').';
  if (!c.hasUpdate) return 'ПК-версия: установлена последняя' + (c.version ? ' (' + c.version + ')' : '') + '.';
  if (!(await askPc(describeUpdate(c)))) return 'ПК-версия: обновление отложено.';
  msg.textContent = 'Обновляю ПК-версию…';
  const r = await pcFetch('/api/update/apply', { method: 'POST', headers: { 'x-ig-action': 'update' } }, 300000);
  if (!r || !r.ok) throw new Error((r && (r.message || r.error)) || 'ошибка обновления');
  if (r.restarting) {
    msg.textContent = 'ПК-версия перезапускается…';
    const up = await waitPc();
    return applySummary(r) + (up ? '' : ' Сервер пока не ответил: проверьте новое окно приложения.');
  }
  return applySummary(r);
}

async function fullRefresh() {
  const btn = $('cfgRfGo'), msg = $('cfgRfMsg');
  btn.disabled = true;
  let pcNote = '';
  try { pcNote = await pcStep(msg); } catch (e) { pcNote = 'ПК-версия: ' + (e && e.message || e); }
  msg.textContent = 'Скачиваю свежие файлы…';
  try {
    const r = await crawl((d, n) => { msg.textContent = `Скачиваю свежие файлы: ${d} из ${n}`; });
    if (r.done < 3) throw new Error('нет связи с сервером');
    msg.textContent = 'Очищаю кэш…';
    if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map((g) => g.unregister())); }
    if (window.caches) { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); }
    msg.textContent = `Готово: обновлено файлов ${r.done}.` + (pcNote ? ' ' + pcNote : '') + ' Перезапускаю…';
    setTimeout(() => { location.replace(r.base + '?r=' + Date.now()); }, pcNote ? 2500 : 400);
  } catch (e) {
    btn.disabled = false;
    msg.textContent = 'Не удалось обновить: ' + e.message + '. Кэш не тронут, приложение работает как раньше.' + (pcNote ? ' ' + pcNote : '');
  }
}

function mount() {
  const sh = $('cfgSheet');
  if (!sh || sh.hidden || $('cfgRefresh')) return;
  const note = sh.querySelector('.note');
  const wrap = document.createElement('div');
  wrap.id = 'cfgRefresh';
  wrap.innerHTML = '<h3>Обновление приложения</h3><p class="hint">Полное обновление работает как Ctrl+Shift+R: приложение заново скачивает все файлы, очищает кэш и перезапускается. Если на этом компьютере запущена ПК-версия, она тоже проверяется: при наличии обновления откроется окно с версией и списком изменений, установка только после вашего подтверждения. Ваши данные, аккаунты, журнал и настройки при этом не удаляются, переустанавливать иконку на экране «Домой» не нужно.</p><div class="row"><button class="btn sm" id="cfgRfGo">Полное обновление</button></div><p class="hint" id="cfgRfMsg"></p>';
  if (note) note.before(wrap); else sh.querySelector('.panel').appendChild(wrap);
  $('cfgRfGo').onclick = fullRefresh;
}
new MutationObserver(mount).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
mount();
