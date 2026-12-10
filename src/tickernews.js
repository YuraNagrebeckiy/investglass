// Блок «Новости» в карточке актива из «Общего анализа»: заголовки из общей ленты (через Google Таблицу), отобранные по названию и тикеру бумаги.
// Если по бумаге ничего не нашлось, показывает общие новости рынка и прямо об этом пишет.
import { lastRun } from './engine/scan.js';
import * as moex from './data/moex.js';
import { describe } from './descdata.js';
import { aliasesFor, matchNews, generalNews } from './engine/newsmatch.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MARKET_BY_LABEL = { 'Крипта': 'crypto', 'Акция': 'stock', 'Фонд': 'fund', 'Металл': 'metal', 'Валюта': 'fx' };
let current = null, feedP = null, feedT = 0;

async function feed() {
  if (feedP && Date.now() - feedT < 10 * 60e3) return feedP;
  feedT = Date.now();
  feedP = (async () => {
    const c = await fetch('config/sheets.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!c || !c.url) throw new Error('Google Таблица не подключена');
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(`${c.url}?a=pub&k=news`, { redirect: 'follow', signal: ctl.signal });
      const j = await r.json();
      if (!j || !j.ok) throw new Error((j && j.err) || 'лента не ответила');
      return j;
    } catch (e) { throw new Error(e.name === 'AbortError' ? 'лента не ответила за 20 с' : (e.message || 'лента недоступна')); } finally { clearTimeout(t); }
  })();
  feedP.catch(() => { feedP = null; });
  return feedP;
}

const when = (d) => (d ? new Date(d * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const li = (it) => `<li><a href="${esc(it.u)}" target="_blank" rel="noopener noreferrer">${esc(it.t)}</a> <small class="hint">${esc(it.s)}${it.d ? ', ' + when(it.d) : ''}</small></li>`;

async function html(r) {
  let j;
  try { j = await feed(); } catch (e) { return `<h3>Новости</h3><p class="hint">Лента новостей недоступна: ${esc(e.message)}. Лента идёт через вашу Google Таблицу, с некоторых сетей она не открывается.</p>`; }
  const reg = moex.registry.get(r.id) || {};
  let coinName = '';
  if (r.market === 'crypto') { try { coinName = describe({ id: r.id, name: r.name }, { market: 'crypto' }).names.name || ''; } catch { /* без названия */ } }
  const aliases = aliasesFor(r, { full: reg.full, coinName });
  const own = matchNews(j.items, aliases), src = (j.sources || []).join(', ');
  const foot = `<p class="hint">Заголовки из общей ленты (${esc(src)}), обновлена ${j.updated ? new Date(j.updated).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '—'}. По малоизвестным бумагам заголовков может не быть. Новости не оценивают влияние на цену: прочтите источник.</p>`;
  if (own.length) return `<h3>Новости по бумаге</h3><ul>${own.map(li).join('')}</ul>${foot}`;
  const gen = generalNews(j.items, r.market);
  return `<h3>Новости</h3><p>В последних заголовках ленты ${esc(r.name)} не упоминается (искали: ${esc(aliases.join(', ') || '—')}). ${gen.length ? 'Ниже общие новости ' + (r.market === 'crypto' ? 'крипторынка' : 'рынка и макроэкономики') + ', которые могут влиять на цену.' : ''}</p>${gen.length ? `<ul>${gen.map(li).join('')}</ul>` : ''}${foot}`;
}

async function mount(card) {
  const r = current; if (!r) return;
  const box = document.createElement('div'); box.id = 'tnBox'; box.innerHTML = '<h3>Новости</h3><p class="hint">Загружаю заголовки…</p>';
  const plan = card.querySelector('#tpBox');
  if (plan) card.insertBefore(box, plan); else card.appendChild(box);
  try { box.innerHTML = await html(r); } catch (e) { box.innerHTML = '<h3>Новости</h3><p class="hint">Не удалось собрать новости: ' + esc(e.message) + '</p>'; }
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const tr = e.target && e.target.closest ? e.target.closest('#ogT tr[data-i]') : null;
    if (!tr) return;
    const name = tr.children[0].textContent.trim(), market = MARKET_BY_LABEL[tr.children[1].textContent.trim()], dir = tr.children[2].textContent.trim().startsWith('Long') ? 'long' : 'short';
    current = lastRun.results.find((x) => x.name === name && x.market === market && x.dir === dir) || null;
  }, true);
  new MutationObserver(() => {
    const card = document.querySelector('#ogD .card-og');
    if (card && current && !card.dataset.tn) { card.dataset.tn = '1'; mount(card); }
  }).observe(document.body, { childList: true, subtree: true });
}
