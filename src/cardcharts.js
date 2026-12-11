// Графики в карточке актива из «Общего анализа».
// 1. Вверху «График идеи»: листаемый и масштабируемый график с вкладками таймфреймов горизонта (краткосрок, среднесрок, долгосрок), идеей Long или Short,
//    уровнями поддержки и сопротивления, входом, стопом, тейком, зонами прибыли и риска и предполагаемым движением цены.
// 2. В блоке «Технический анализ»: свечи с EMA, уровнями сделки, RSI и MACD.
// 3. В блоке «Свечной анализ»: увеличенные последние свечи с фигурами и учебный пример каждой найденной фигуры.
// Рисуется собственным SVG, внешних библиотек и сети не требуется: берутся уже загруженные свечи сканера.
import { lastRun, HZ } from './engine/scan.js';
import { candleChart, exampleChart } from './engine/svgchart.js';
import { ideaChart } from './engine/ideachart.js';
import { levelsFrom } from './engine/sr.js';

const MARKET_BY_LABEL = { 'Крипта': 'crypto', 'Акция': 'stock', 'Фонд': 'fund', 'Металл': 'metal', 'Валюта': 'fx' };
const TF_ORDER = ['5m', '10m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'];
const TF_NAME = { '5m': '5 минут', '10m': '10 минут', '15m': '15 минут', '30m': '30 минут', '1h': '1 час', '4h': '4 часа', '1d': '1 день', '1w': '1 неделя', '1M': '1 месяц' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
let current = null;

const clean = (arr) => (arr || []).map((c) => ({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c })).filter((c) => [c.o, c.h, c.l, c.c].every(Number.isFinite));
const fmtX = (tf) => (c) => {
  const d = new Date((c.t > 1e12 ? c.t : c.t * 1000));
  return /^(1d|1w|1M)/.test(String(tf)) ? d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' }) : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const css = document.createElement('style');
css.textContent = '.ccBox{margin:6px 0 10px}.ccBox svg{display:block;max-width:100%}.ccEx{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:6px 0 2px}.ccEx svg{width:200px;flex:0 0 auto}.ccEx small{flex:1 1 180px;opacity:.75}.ccTabs,.ccCtl{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}.ccTabs button.on{font-weight:700;outline:2px solid currentColor}.ccView{touch-action:pan-y;cursor:grab}';
document.head.appendChild(css);

function mountIdea(card, r) {
  const tfs = TF_ORDER.filter((tf) => r.byTf && Array.isArray(r.byTf[tf]) && r.byTf[tf].length >= 10);
  if (!tfs.length) return;
  const long = r.dir !== 'short', hz = HZ[r.horizon] || {}, st = { tf: tfs.includes(r.mainTf) ? r.mainTf : tfs[0], show: 80, off: 0 }, srCache = {};
  const box = document.createElement('div');
  box.className = 'ccBox ccIdea';
  box.innerHTML = `<h3>График идеи</h3><p class="hint"><b>${long ? 'Long (покупка)' : 'Short (продажа)'}</b>, ${esc(hz.label || '')}: ${esc(hz.note || '')}. Вход около ${px(r.price)}, стоп ${px(r.stop)}, тейк ${px(r.tp)}, прибыль к риску после комиссий ${nf(r.rr, 2)}.${r.needMargin ? ' Для акций и фондов Short это маржинальная торговля.' : ''}</p>
  <div class="ccTabs">${tfs.map((tf) => `<button type="button" class="mini" data-tf="${esc(tf)}">${esc(TF_NAME[tf] || tf)}</button>`).join('')}</div>
  <div class="ccView"></div>
  <div class="ccCtl"><button type="button" class="mini" data-act="back">← назад</button><button type="button" class="mini" data-act="fwd">вперёд →</button><button type="button" class="mini" data-act="zin">+ крупнее</button><button type="button" class="mini" data-act="zout">− мельче</button><button type="button" class="mini" data-act="now">к последней свече</button></div>
  <p class="hint">График листается пальцем или мышью, масштаб меняется кнопками, колесом или щипком. Свечи показывают то, что уже было. Пунктирная стрелка и зоны справа это сценарий идеи, а не прогноз: зелёная зона до тейка, красная до стопа. Серая линия вход, красная стоп, зелёная тейк. П1–П3 уровни поддержки, С1–С3 сопротивления (найдены по локальным экстремумам). Синяя линия EMA 12, оранжевая EMA 26. Уровни вход, стоп и тейк посчитаны по основному таймфрейму горизонта и одинаковы на всех вкладках.</p>`;
  const h2 = card.querySelector('h2');
  if (h2) h2.insertAdjacentElement('afterend', box); else card.insertAdjacentElement('afterbegin', box);
  const view = box.querySelector('.ccView');
  let queued = false;
  const render = () => {
    queued = false;
    const cs = clean(r.byTf[st.tf]);
    if (cs.length < 2) { view.innerHTML = '<p class="hint">Нет свечей для этого таймфрейма.</p>'; return; }
    st.show = Math.max(20, Math.min(st.show, cs.length, 400)); st.off = Math.max(0, Math.min(st.off, cs.length - st.show));
    srCache[st.tf] = srCache[st.tf] || levelsFrom(cs);
    view.innerHTML = ideaChart({ candles: cs, dir: r.dir, entry: r.price, stop: r.stop, tp: r.tp, sr: srCache[st.tf], show: st.show, offset: Math.round(st.off), ema: [12, 26], xlabel: fmtX(st.tf), title: 'График идеи ' + (r.name || r.id) + ', ' + (TF_NAME[st.tf] || st.tf) });
    box.querySelectorAll('[data-tf]').forEach((b) => b.classList.toggle('on', b.dataset.tf === st.tf));
  };
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(render); } };
  const slotPx = () => (view.clientWidth || 600) / (st.show + (Math.round(st.off) === 0 ? 26 : 0));
  box.addEventListener('click', (e) => {
    const t = e.target.closest ? e.target.closest('button') : null;
    if (!t) return;
    if (t.dataset.tf) { st.tf = t.dataset.tf; st.off = 0; redraw(); return; }
    const a = t.dataset.act;
    if (a === 'back') st.off += st.show * 0.3; else if (a === 'fwd') st.off -= st.show * 0.3; else if (a === 'zin') st.show = Math.round(st.show / 1.4); else if (a === 'zout') st.show = Math.round(st.show * 1.4); else if (a === 'now') st.off = 0;
    if (a) redraw();
  });
  const ptrs = new Map(); let pinch = 0;
  const dist = () => { const p = [...ptrs.values()]; return p.length > 1 ? Math.abs(p[0] - p[1]) : 0; };
  view.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, e.clientX); try { view.setPointerCapture(e.pointerId); } catch { /* не поддерживается */ } pinch = dist(); });
  view.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, e.clientX);
    if (ptrs.size === 1) st.off += (e.clientX - prev) / slotPx();
    else { const d = dist(); if (pinch > 0 && d > 0) st.show = Math.round(st.show * (pinch / d)); pinch = d; }
    redraw();
  });
  const up = (e) => { ptrs.delete(e.pointerId); pinch = dist(); };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  view.addEventListener('wheel', (e) => { e.preventDefault(); if (e.shiftKey) st.off += (e.deltaY > 0 ? -1 : 1) * st.show * 0.1; else st.show = Math.round(st.show * (e.deltaY > 0 ? 1.15 : 1 / 1.15)); redraw(); }, { passive: false });
  render();
}

async function mount(card, r) {
  try { mountIdea(card, r); } catch { /* график идеи не критичен */ }
  const cs = clean(r.main);
  if (cs.length < 10) return;
  const xl = fmtX(r.mainTf), tf = esc(r.mainTf || '');
  const levels = [{ v: r.price, label: 'Вход', color: '#8b949e' }, { v: r.stop, label: 'Стоп', color: '#f85149' }, { v: r.tp, label: 'Цель', color: '#2ea043' }];
  const h3s = [...card.querySelectorAll('h3')];
  const tech = h3s.find((h) => h.textContent.trim() === 'Технический анализ');
  if (tech) {
    tech.insertAdjacentHTML('afterend', `<div class="ccBox">${candleChart({ candles: cs, show: 90, ema: [12, 26], levels, rsi: true, macd: true, xlabel: xl, title: 'График ' + (r.name || r.id) + ', ' + (r.mainTf || '') })}<p class="hint">Свечи ${tf}, последние ${Math.min(90, cs.length)}. Синяя линия: EMA 12, оранжевая: EMA 26. Серая пунктирная линия: вход, красная: стоп, зелёная: цель. Ниже RSI (выше 70 перекупленность, ниже 30 перепроданность) и MACD (столбики показывают силу движения).</p></div>`);
  }
  let list = [];
  try { const m = await import('./candles.js'); if (m.scan && cs.length > 8) list = m.scan(cs).map((x) => ({ ...x, ago: cs.length - 1 - x.i })); } catch { /* без фигур */ }
  const candle = h3s.find((h) => h.textContent.trim().startsWith('Свечной анализ'));
  if (candle) {
    const marks = list.map((x) => ({ i0: x.i - x.len + 1, i1: x.i, label: esc(x.name) }));
    candle.insertAdjacentHTML('afterend', `<div class="ccBox">${candleChart({ candles: cs, show: 26, marks, xlabel: xl, title: 'Последние свечи ' + (r.name || r.id) })}<p class="hint">Как читать: зелёная свеча закрылась выше открытия, красная ниже. Тело идёт от открытия до закрытия, тонкие линии (тени) показывают максимум и минимум. Жёлтым выделены свечи найденных фигур.</p></div>`);
    const ul = candle.nextElementSibling && candle.nextElementSibling.nextElementSibling;
    if (ul && ul.tagName === 'UL') {
      ul.querySelectorAll('li').forEach((li) => {
        const b = li.querySelector('b'); if (!b) return;
        const svg = exampleChart(b.textContent.trim());
        if (svg) li.insertAdjacentHTML('beforeend', `<div class="ccEx">${svg}<small>Так фигура выглядит в идеальном виде (учебный пример, не реальные цены). Выделены свечи фигуры, перед ней показан тренд.</small></div>`);
      });
    }
  }
}

document.addEventListener('click', (e) => {
  const tr = e.target && e.target.closest ? e.target.closest('#ogT tr[data-i]') : null;
  if (!tr) return;
  const name = tr.children[0].textContent.trim(), market = MARKET_BY_LABEL[tr.children[1].textContent.trim()], dir = tr.children[2].textContent.trim().startsWith('Long') ? 'long' : 'short';
  current = lastRun.results.find((x) => x.name === name && x.market === market && x.dir === dir) || null;
}, true);
new MutationObserver(() => {
  const card = document.querySelector('#ogD .card-og');
  if (card && current && !card.dataset.cc) { card.dataset.cc = '1'; mount(card, current).catch(() => {}); }
}).observe(document.body, { childList: true, subtree: true });
