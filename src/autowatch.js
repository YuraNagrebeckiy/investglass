// Наблюдение за сигналами автоторговли (логика и тесты: engine/autowatch.js). Показывает, что стало с каждым кандидатом из «Общего анализа»: вошла, отказ с причиной, не дошла до анализа, ждёт проверки.
// Источники: сообщения прохода (строка активности панели автоторговли), позиции и журнал решений хранилища. Только чтение, торговлю и панель не меняет.
// Сообщения прохода запоминаются в localStorage (ig_autowatch), пока на странице есть строка активности панели.
import { createStore, idbBackend } from './store/simstore.js';
import { cachedFor } from './overview.js';
import { HZS } from './engine/watch.js';
import { HZ } from './engine/scan.js';
import { feed, mergeObs, rowsOf, countsOf } from './engine/autowatch.js';

const KEY = 'ig_autowatch', CLS = ['crypto', 'moex'];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const stores = {};
const store = (c) => (stores[c] ||= createStore(idbBackend('investglass-sim-' + c)));
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = (m) => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* нет места */ } };

// Кандидаты так же, как их собирает автоторговля: последний просмотр по всем горизонтам, без повторов.
function candidates() {
  const seen = new Set(), list = [];
  let at = null;
  for (const hz of HZS) {
    const c = cachedFor(hz);
    if (!c) continue;
    at = at == null ? c.at : Math.min(at, c.at);
    for (const r of c.results) { const k = `${r.market}:${r.id}:${hz}`; if (!seen.has(k)) { seen.add(k); list.push({ market: r.market, id: r.id, name: r.name, hz, dir: r.dir }); } }
  }
  return { list, at };
}

const st = {};
let last = '';
function onText(raw) {
  const t = String(raw || '').trim();
  if (!t || t === last) return;
  last = t;
  const got = feed(st, t, Date.now());
  if (!got.length) return;
  const { list } = candidates(), out = [];
  for (const o of got) {
    if (o.hz) { out.push(o); continue; }
    for (const c of list) if ((c.name || c.id) === o.name) out.push({ ...o, hz: c.hz });
  }
  if (out.length) save(mergeObs(load(), out));
}

function attach() {
  const el = $('apActivity');
  if (!el || el.__aw) return;
  el.__aw = true;
  new MutationObserver((recs) => {
    for (const r of recs) {
      if (r.type === 'characterData') onText(r.target.data);
      else for (const n of r.addedNodes) onText(n.textContent);
    }
  }).observe(el, { childList: true, characterData: true, subtree: true });
}

const cell = (s) => `<td>${s}</td>`;
const ICON = { open: '✅ вошла', closed: '☑ закрыта', reject: '⛔ отказ', skip: '⏸ не дошла до анализа', limit: '⚠ не открыта', wait: '⏳ ждёт проверки' };
const when = (ms) => (ms > 0 ? new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

export async function watchHtml() {
  const { list, at } = candidates();
  if (!list.length) return '<p class="hint"><b>Наблюдение за сигналами:</b> результатов просмотра пока нет, они появятся после просмотра «Общего анализа».</p>';
  const positions = [], decisions = [];
  for (const c of CLS) { try { positions.push(...await store(c).listPositions()); decisions.push(...await store(c).listDecisions(500)); } catch { /* хранилище недоступно */ } }
  const rows = rowsOf({ cands: list, obs: load(), positions, decisions, scanAt: at || 0 }), n = countsOf(rows);
  const head = `Наблюдение за сигналами: ${rows.length} кандидатов, в сделке ${n.open || 0}, отказ ${n.reject || 0}, ждут проверки ${n.wait || 0}${n.skip || n.limit ? `, без сделки по лимитам ${(n.skip || 0) + (n.limit || 0)}` : ''}`;
  const body = rows.map((r) => `<tr>${cell(esc(r.name))}${cell(esc((HZ[r.hz] && HZ[r.hz].label) || r.hz))}${cell(r.dir === 'short' ? 'Short' : 'Long')}${cell(ICON[r.status] || esc(r.status))}${cell(esc(r.text))}${cell(esc(when(r.at)))}</tr>`).join('');
  return `<details><summary><b>${esc(head)}</b></summary><p class="hint">Кандидаты из просмотра от ${esc(when(at))}. Статус берётся из последней проверки автоторговли: причина отказа видна, пока страница была открыта во время прохода или записана в журнал решений.</p><div class="scroll"><table><tr><th>Актив</th><th>Горизонт</th><th>Сигнал</th><th>Статус</th><th>Причина</th><th>Когда</th></tr>${body}</table></div></details>`;
}

if (typeof document !== 'undefined') {
  attach();
  new MutationObserver(attach).observe(document.body, { childList: true, subtree: true });
}
