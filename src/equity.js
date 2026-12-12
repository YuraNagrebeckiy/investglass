// Диаграмма общего капитала в «Кабинете»: точка раз в 30 минут (пока страница открыта), после каждой новой операции и по кнопке «Обновить сейчас».
// Плановая точка и кнопка сначала заново загружают курсы валют и цены открытых сделок, чтобы весь портфель обновлялся вместе.
// Капитал считается тем же ядром, что и итог в «Кабинете» (core.portfolio).
import { store } from './ledgerstore.js';
import { portfolio } from './engine/core.js';
import { quote, CURRENCIES } from './engine/fxops.js';
import { tradeValue } from './engine/tradeops.js';
import { addPoint, slice, stats, chartModel, due } from './engine/equity.js';
import * as okx from './data/okx.js';
import { plugins } from './cabplug.js';
import { refreshBondData } from './bonds2.js';
import { tradePrices } from './jsync.js';
import * as moex from './data/moex.js';

const KEY = 'ig_equity', $ = (id) => document.getElementById(id);
const nf = (x) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(x);
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(x));
const quotes = {};
let range = '1d', busy = false;

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const save = (h) => { try { localStorage.setItem(KEY, JSON.stringify(h)); } catch { /* память переполнена */ } };

// Курсы валют и цены открытых сделок загружаются заново, все вместе.
async function refreshAll() {
  const s = store.read(), open = [];
  for (const b of s.brokers) for (const p of Object.values(b.positions || {})) open.push(p);
  await Promise.all([
    refreshBondData(true).catch(() => {}),
    ...CURRENCIES.map(async (c) => {
      try { const r = await moex.fx(c, '1d'), last = r.candles[r.candles.length - 1]; if (last && last.c > 0) quotes[c] = quote(last.c, 0.0002); } catch { /* курс не получен: оценка по цене покупки */ }
    }),
    ...open.map(async (p) => {
      try { const cs = await (p.market === 'crypto' ? okx : moex).candles(p.symbol, '1h'); if (cs && cs.length) tradePrices[p.symbol] = cs[cs.length - 1].c; } catch { /* цена не получена: сделка оценивается по марже */ }
    }),
  ]);
}

function sample() {
  if (!store) return;
  const s = store.read(), old = load(), start = s.ops.length && s.ops.length < 2000 ? s.ops[s.ops.length - 1].ts : (old || {}).start;
  const p = portfolio(s, { quotes, prices: {}, extra: tradeValue(s, tradePrices, quotes) + plugins.filter((x) => !x.prices && x.valueOf).reduce((a, x) => a + x.valueOf(s), 0) });
  save({ ...addPoint(old, Date.now(), p.total, s.external, start), seq: s.seq });
  draw();
}

// Полное обновление: курсы и цены заново, затем точка. Вызывается планово и по кнопке.
async function full() {
  if (busy || !store) return;
  busy = true; draw();
  try { await refreshAll(); sample(); } finally { busy = false; draw(); }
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
  box.innerHTML = `<h3>Динамика капитала</h3><div class="row">${btn('1h', 'Час')}${btn('1d', 'Сутки')}${btn('7d', 'Неделя')}${btn('all', 'Всё')}<button class="btn sm" id="eqNow" type="button"${busy ? ' disabled' : ''}>${busy ? 'Обновляю…' : 'Обновить сейчас'}</button></div>` +
    (m ? `<svg viewBox="0 0 640 200" role="img" style="width:100%;height:auto"><path d="${m.external}" fill="none" stroke="#857E71" stroke-width="1.5" stroke-dasharray="5 4"/><path d="${m.total}" fill="none" stroke="${st.change >= 0 ? '#3F7052' : '#A94841'}" stroke-width="2.5"/><text x="4" y="14" font-size="11" fill="currentColor">${nf(m.hi)} ₽</text><text x="4" y="196" font-size="11" fill="currentColor">${nf(m.lo)} ₽</text></svg>` +
      `<p class="hint">Сейчас ${nf(st.last)} ₽. За период: ${sg(st.change)} ₽ (${sg(st.pct)} %), минимум ${nf(st.min)} ₽, максимум ${nf(st.max)} ₽. Сплошная линия капитал, пунктир вложено извне. Точка пишется раз в 30 минут, пока страница открыта, после каждой операции и по кнопке «Обновить сейчас»: она заново загружает курсы валют и цены сделок и сразу добавляет точку.</p>`
      : '<p class="hint">Диаграмма появится, когда накопится хотя бы две точки (плановая раз в 30 минут, или нажмите «Обновить сейчас» дважды).</p>');
  box.querySelectorAll('[data-eq]').forEach((b) => { b.onclick = () => { range = b.dataset.eq; draw(); }; });
  const now = $('eqNow'); if (now) now.onclick = full;
}

if (typeof document !== 'undefined') {
  // Раз в минуту проверяем, не пора ли плановой точке (интервал 30 минут); при первом запуске и после долгого перерыва она пишется сразу.
  setInterval(() => { if (due(load(), Date.now())) full(); }, 60000); setTimeout(() => { if (due(load(), Date.now())) full(); }, 4000);
  // Новая операция (покупка, закрытие, пополнение) меняет состав портфеля, поэтому точка пишется сразу. Обновление цен без операций точек не добавляет.
  window.addEventListener('ig-ledger', () => { const h = load(); if (!h || h.seq !== store.read().seq) sample(); });
  new MutationObserver(() => { const sec = $('cabinet'); if (sec && sec.classList.contains('on') && !$('eqChart')) draw(); }).observe(document.body, { childList: true, subtree: true });
}
