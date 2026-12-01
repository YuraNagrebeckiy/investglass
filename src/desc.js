// Карточка актива: названия и коды с кнопками «Копировать», описание отрасли, причины роста и падения, связанные активы.
import { describe } from './descdata.js';
import * as moex from './data/moex.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const css = document.createElement('style');
css.textContent = `
#descBox{margin:0 0 14px}#descBox .dxTag{display:inline-block;padding:2px 10px;border-radius:999px;font:600 12px var(--head);background:var(--chip,rgba(120,140,170,.18));margin-right:6px}
#descBox .cpRow{display:flex;align-items:center;gap:8px;margin:4px 0;font-size:14px}#descBox .cpRow small{flex:none;min-width:96px;opacity:.65}#descBox .cpRow b{flex:1;overflow-wrap:anywhere;font-weight:600}
#descBox .cp{flex:none;padding:3px 10px;border-radius:10px;border:1px solid var(--grid,#ccd);background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}
.dx{border-top:1px solid var(--grid,rgba(120,140,170,.25))}.dxh{width:100%;display:flex;justify-content:space-between;align-items:center;padding:11px 2px;background:none;border:0;color:inherit;font:600 14px var(--head);text-align:left;cursor:pointer}
.dxh i{width:8px;height:8px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);transition:transform .3s ease;margin-right:4px}.dx.open .dxh i{transform:rotate(-135deg)}
.dxb{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows .32s ease,opacity .3s ease}.dx.open .dxb{grid-template-rows:1fr;opacity:1}.dxi{overflow:hidden}.dxi ul{margin:0 0 10px;padding-left:18px}.dxi li{margin:5px 0}
.dxw{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}.dxw button{padding:5px 10px;border-radius:12px;border:1px solid var(--grid,#ccd);background:transparent;color:inherit;font:inherit;font-size:13px;cursor:pointer;text-align:left}.dxw small{display:block;opacity:.65}
#scanTbl td small.sub{display:block;opacity:.6;font-size:11px;font-weight:400}`;
document.head.appendChild(css);

function identify() {
  const sh = $('sheet');
  if (!sh || sh.hidden) return null;
  const head = sh.querySelector('h2'), title = head && head.firstChild ? head.firstChild.textContent.trim() : '';
  const o = sh.querySelector('a[href*="okx.com/trade-spot/"]');
  if (o) { const m = /trade-spot\/([^/?#]+)/.exec(o.href); if (m) { const id = m[1].toUpperCase(); return { market: 'crypto', a: { id, name: id.replace('-USDT', '') } }; } }
  const s = sh.querySelector('a[href*="issue.aspx?code="]');
  if (s) { try { const id = new URL(s.href).searchParams.get('code'); const a = moex.registry.get(id) || { id, name: title || id }; return { market: 'stocks', a, kind: moex.kindOf(id) }; } catch { /* нет ссылки */ } }
  return null;
}

function namesRows(n, kind) {
  const R = [];
  if (kind === 'crypto') R.push(['Монета', n.name], ['Символ', n.code], ['Пара на бирже', n.pair]);
  else R.push(['Название', n.name], ['Полное название', n.full && n.full !== n.name ? n.full : ''], ['Код (тикер)', n.code], ['ISIN', n.isin && n.isin !== n.code ? n.isin : '']);
  return R.filter((r) => r[1]);
}
const list = (a) => '<ul>' + a.map((t) => `<li>${esc(t)}</li>`).join('') + '</ul>';
const sec = (title, body, open) => `<section class="dx${open ? ' open' : ''}"><button class="dxh" aria-expanded="${open ? 'true' : 'false'}">${esc(title)}<i></i></button><div class="dxb"><div class="dxi">${body}</div></div></section>`;

function html(d) {
  const rows = namesRows(d.names, d.kind).map(([l, v]) => `<div class="cpRow"><small>${esc(l)}</small><b>${esc(v)}</b><button class="cp" data-v="${esc(v)}">Копировать</button></div>`).join('');
  const chips = d.w.map(([id, why]) => `<button data-w="${esc(id)}">${esc(id)}<small>${esc(why)}</small></button>`).join('');
  return `<div class="dxTop"><span class="dxTag">${esc(d.sector)}</span></div><p>${esc(d.tagline)}${d.summary ? ' ' + esc(d.summary) : ''}</p>${rows}` +
    sec('От чего зависит цена', list(d.d), false) + sec('Новостные причины роста и падения', list(d.n) + '<p class="hint">Новость сама по себе ничего не обещает: важно, насколько она неожиданна для рынка.</p>', false) +
    sec('Что смотреть рядом', `<div class="dxw">${chips}</div><p class="hint">Нажмите на код: если актив есть в таблице, откроется его окно, иначе код скопируется для поиска.</p>`, false) +
    sec('Риски и что учесть', `<p>${esc(d.r)}</p><p class="hint">Это общая справка, а не инвестиционная рекомендация. Проверяйте актуальные новости и отчётность эмитента.</p>`, false);
}

async function copy(v) {
  try { await navigator.clipboard.writeText(v); return true; } catch { /* запасной способ для iOS */ }
  const t = document.createElement('textarea');
  t.value = v; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* нет доступа */ }
  t.remove(); return ok;
}

function openRelated(id) {
  const rows = [...document.querySelectorAll('#scanTbl tr[data-id]')];
  const hit = rows.find((r) => r.dataset.id === id || r.dataset.id === id + '-USDT');
  if (hit) { hit.click(); return true; }
  return false;
}

function mount() {
  const sh = $('sheet');
  if (!sh || sh.hidden || $('descBox')) return;
  const aside = sh.querySelector('aside');
  if (!aside) return;
  const idn = identify();
  if (!idn) return;
  const d = describe(idn.a, { market: idn.market, kind: idn.kind });
  const box = document.createElement('div');
  box.id = 'descBox';
  box.innerHTML = html(d);
  aside.prepend(box);
  box.addEventListener('click', async (e) => {
    const h = e.target.closest('.dxh');
    if (h) { const s = h.parentElement; s.classList.toggle('open'); h.setAttribute('aria-expanded', s.classList.contains('open')); return; }
    const c = e.target.closest('.cp');
    if (c) { const ok = await copy(c.dataset.v); const t = c.textContent; c.textContent = ok ? 'Скопировано' : 'Не вышло'; setTimeout(() => { c.textContent = t; }, 1400); return; }
    const w = e.target.closest('[data-w]');
    if (w) { const id = w.dataset.w; if (!openRelated(id)) { const ok = await copy(id); const sm = w.querySelector('small'), t = sm.textContent; sm.textContent = ok ? 'код скопирован, найдите в поиске' : t; setTimeout(() => { sm.textContent = t; }, 2200); } }
  });
}

// В таблице анализа под названием показываем код актива.
function decorateTable() {
  document.querySelectorAll('#scanTbl tr[data-id]').forEach((r) => {
    const td = r.children[1];
    if (td && !td.querySelector('small.sub')) td.insertAdjacentHTML('beforeend', `<small class="sub">${esc(r.dataset.id)}</small>`);
  });
}
new MutationObserver(() => { mount(); decorateTable(); }).observe(document.body, { childList: true, subtree: true });
mount(); decorateTable();
