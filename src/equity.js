// Диаграмма общего капитала в «Кабинете»: точка каждые 30 секунд и при каждой операции, пока страница открыта.
// Курсы валют обновляются раз в 5 минут. Капитал считается тем же ядром, что и итог в «Кабинете» (core.portfolio).
import { store } from './ledgerstore.js';
import { portfolio } from './engine/core.js';
import { quote, CURRENCIES } from './engine/fxops.js';
import { tradeValue } from './engine/tradeops.js';
import { addPoint, slice, stats, chartModel } from './engine/equity.js';
import { tradePrices } from './jsync.js';
import * as moex from './data/moex.js';

const KEY = 'ig_equity', $ = (id) => document.getElementById(id);
const nf = (x) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(x);
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(x));
const quotes = {};
let range = '1d', qAt = 0;

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const save = (h) => { try { localStorage.setItem(KEY, JSON.stringify(h)); } catch { /* память переполнена */ } };

async function refreshQuotes() {
  if (Date.now() - qAt < 300000) return;
  qAt = Date.now();
  await Promise.all(CURRENCIES.map(async (c) => {
    try { const r = await moex.fx(c, '1d'), last = r.candles[r.candles.length - 1]; if (last && last.c > 0) quotes[c] = quote(last.c, 0.0002); } catch { /* курс не получен: оценка по цене покупки */ }
  }));
}

function sample() {
  if (!store) return;
  const s = store.read(), start = s.ops.length && s.ops.length < 2000 ? s.ops[s.ops.length - 1].ts : (load() || {}).start;
  const p = portfolio(s, { quotes, prices: {}, extra: tradeValue(s, tradePrices, quotes) });
  save(addPoint(load(), Date.now(), p.total, s.external, start));
  draw();
}

function draw() {
  const sec = $('cabinet'); if (!sec || !sec.classList.contains('on')) return;
  const h = load(), pts = h ? slice(h.pts, range, Date.now()) : [], st = stats(pts), m = chartModel(pts);
  let box = $('eqChart');
  if (!box) {
    const anchor = [...sec.querySelectorAll('h3')].find((x) => /Свободные средства/.test(x.textContent));
    if (!anchor) return;
    box = document.createElement('div'); box.id = 'eqChart'; anchor.before(box);
  }
  const btn = (k, t) => `<button class="btn sm ${range === k ? '' : 'ghost'}" data-eq="${k}" type="button">${t}</button>`;
  box.innerHTML = `<h3>Динамика капитала</h3><div class="row">${btn('1h', 'Час')}${btn('1d', 'Сутки')}${btn('7d', 'Неделя')}${btn('all', 'Всё')}</div>` +
    (m ? `<svg viewBox="0 0 640 200" role="img" style="width:100%;height:auto"><path d="${m.external}" fill="none" stroke="#857E71" stroke-width="1.5" stroke-dasharray="5 4"/><path d="${m.total}" fill="none" stroke="${st.change >= 0 ? '#3F7052' : '#A94841'}" stroke-width="2.5"/><text x="4" y="14" font-size="11" fill="currentColor">${nf(m.hi)} ₽</text><text x="4" y="196" font-size="11" fill="currentColor">${nf(m.lo)} ₽</text></svg>` +
      `<p class="hint">Сейчас ${nf(st.last)} ₽. За период: ${sg(st.change)} ₽ (${sg(st.pct)} %), минимум ${nf(st.min)} ₽, максимум ${nf(st.max)} ₽. Сплошная линия капитал, пунктир вложено извне. Точка пишется каждые 30 секунд, пока страница открыта.</p>`
      : '<p class="hint">Диаграмма появится, когда накопится хотя бы две точки (около минуты при открытой странице).</p>');
  box.querySelectorAll('[data-eq]').forEach((b) => { b.onclick = () => { range = b.dataset.eq; draw(); }; });
}

if (typeof document !== 'undefined') {
  const tick = async () => { await refreshQuotes(); sample(); };
  setInterval(tick, 30000); setTimeout(tick, 4000);
  window.addEventListener('ig-ledger', sample);
  new MutationObserver(() => { const sec = $('cabinet'); if (sec && sec.classList.contains('on') && !$('eqChart')) draw(); }).observe(document.body, { childList: true, subtree: true });
}
