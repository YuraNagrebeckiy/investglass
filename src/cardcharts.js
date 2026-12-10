// Графики в карточке актива из «Общего анализа»: в блоке технического анализа цена со свечами, скользящими средними, уровнями сделки, RSI и MACD;
// в блоке свечного анализа увеличенные последние свечи с подсвеченными фигурами и учебный пример каждой найденной фигуры.
// Рисуется собственным SVG (src/engine/svgchart.js), внешних библиотек и сети не требуется: берутся уже загруженные свечи сканера.
import { lastRun } from './engine/scan.js';
import { candleChart, exampleChart } from './engine/svgchart.js';

const MARKET_BY_LABEL = { 'Крипта': 'crypto', 'Акция': 'stock', 'Фонд': 'fund', 'Металл': 'metal', 'Валюта': 'fx' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let current = null;

const fmtX = (tf) => (c) => {
  const d = new Date((c.t > 1e12 ? c.t : c.t * 1000));
  return /^(1d|1w|d|w)/i.test(String(tf)) ? d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const css = document.createElement('style');
css.textContent = '.ccBox{margin:6px 0 10px}.ccBox svg{display:block;max-width:100%}.ccEx{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:6px 0 2px}.ccEx svg{width:200px;flex:0 0 auto}.ccEx small{flex:1 1 180px;opacity:.75}';
document.head.appendChild(css);

async function mount(card, r) {
  const cs = (r.main || []).map((c) => ({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c })).filter((c) => [c.o, c.h, c.l, c.c].every(Number.isFinite));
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
