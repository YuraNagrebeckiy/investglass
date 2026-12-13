// «График идеи» в карточке «Общего анализа»: свои стоп и тейк до входа. Рекомендация приложения остаётся на графике, ваши уровни рисуются поверх линиями «Мой стоп» и «Мой тейк».
// Потяните маркер ↕ у правого края (на телефоне он не мешает прокрутке страницы) или впишите цену в поля «Мой стоп» и «Мой тейк» блока «Расчёт на вашу сумму»: поля и график связаны.
// График (cardcharts.js) не меняется: модуль следит за его перерисовкой и каждый раз заново накладывает ваши линии по параметрам data-* из SVG.
import { geoFrom, yOf, priceAt, svgY } from './engine/dragmath.js';
import { checkLevels } from './engine/levels.js';

const px = (x) => String(+(+x).toPrecision(7));
const COL = { stop: '#A94841', tp: '#3F7052' }, NAME = { stop: 'Мой стоп', tp: 'Мой тейк' };
const states = new WeakMap();
const $ = (id) => document.getElementById(id);

function geoOf(view) { const svg = view.querySelector('svg'); const g = svg ? geoFrom(svg.dataset) : null; return g ? { svg, g } : null; }

function paint(view) {
  const s = states.get(view), r = geoOf(view);
  if (!s || !r) return;
  const { svg, g } = r;
  svg.querySelectorAll('.myLv').forEach((n) => n.remove());
  const lv = { stop: s.mine ? s.mine.stop : g.stop, tp: s.mine ? s.mine.tp : g.tp };
  let html = '';
  for (const kind of ['stop', 'tp']) {
    const p = lv[kind]; if (!Number.isFinite(p)) continue;
    const y = Math.round(yOf(g, Math.max(g.lo, Math.min(g.hi, p))) * 10) / 10, c = COL[kind];
    if (s.mine) html += `<g class="myLv"><line x1="6" x2="${g.xr}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="2.2"/><text x="${g.xr - 40}" y="${y - 4}" font-size="10" font-weight="700" text-anchor="end" fill="${c}">${NAME[kind]} ${px(p)}</text></g>`;
    html += `<g class="myLv myHandle" data-kind="${kind}" style="touch-action:none;cursor:ns-resize"><rect x="${g.xr - 36}" y="${y - 10}" width="32" height="20" rx="6" fill="${c}" opacity=".92"/><text x="${g.xr - 20}" y="${y + 4}" font-size="12" font-weight="700" text-anchor="middle" fill="#fff" pointer-events="none">↕</text></g>`;
  }
  svg.insertAdjacentHTML('beforeend', html);
}

function paintAll() { document.querySelectorAll('.ccIdea .ccView').forEach(paint); }

function message(view, text) {
  let m = view.parentElement && view.parentElement.querySelector('.ccLvMsg');
  if (!m && view.parentElement) { view.insertAdjacentHTML('afterend', '<p class="hint ccLvMsg"></p>'); m = view.parentElement.querySelector('.ccLvMsg'); }
  if (m) m.textContent = text || '';
}

function toFields(mine) {
  const a = $('tpMyStop'), b = $('tpMyTp');
  for (const [el, v] of [[a, mine ? mine.stop : ''], [b, mine ? mine.tp : '']]) { if (!el) continue; el.value = v === '' ? '' : px(v); el.dispatchEvent(new Event('input', { bubbles: true })); }
}

function wire(view) {
  if (states.has(view)) return;
  const s = { mine: null, drag: null };
  states.set(view, s);
  new MutationObserver(() => paint(view)).observe(view, { childList: true });
  view.addEventListener('pointerdown', (e) => {
    const h = e.target && e.target.closest ? e.target.closest('.myHandle') : null, r = geoOf(view);
    if (!h || !r) return;
    e.stopImmediatePropagation(); e.preventDefault();
    s.drag = { kind: h.dataset.kind, g: r.g, svg: r.svg, prev: s.mine ? { ...s.mine } : null, id: e.pointerId };
    try { view.setPointerCapture(e.pointerId); } catch { /* захват недоступен */ }
    message(view, '');
  }, true);
  view.addEventListener('pointermove', (e) => {
    const d = s.drag; if (!d || e.pointerId !== d.id) return;
    e.stopImmediatePropagation(); e.preventDefault();
    const y = svgY(d.svg.getBoundingClientRect(), d.g, e.clientY), p = priceAt(d.g, y);
    s.mine = { stop: d.kind === 'stop' ? p : (s.mine ? s.mine.stop : d.g.stop), tp: d.kind === 'tp' ? p : (s.mine ? s.mine.tp : d.g.tp) };
    paint(view);
  }, true);
  const end = (e) => {
    const d = s.drag; if (!d || e.pointerId !== d.id) return;
    e.stopImmediatePropagation();
    s.drag = null;
    const chk = s.mine ? checkLevels({ dir: d.g.dir, entry: d.g.entry, stop: s.mine.stop, tp: s.mine.tp, atr: 1 }) : { ok: true };
    if (!chk.ok) { s.mine = d.prev; message(view, chk.error + ' Уровень не изменён.'); paint(view); return; }
    if (s.mine) { s.mine = { stop: +px(s.mine.stop), tp: +px(s.mine.tp) }; message(view, `Ваши уровни: стоп ${px(s.mine.stop)}, тейк ${px(s.mine.tp)}. Рекомендация приложения: стоп ${px(d.g.stop)}, тейк ${px(d.g.tp)} (бледные линии на графике). Нажмите «Рассчитать», чтобы пересчитать объём.`); }
    toFields(s.mine); paint(view);
  };
  view.addEventListener('pointerup', end, true);
  view.addEventListener('pointercancel', end, true);
  paint(view);
}

if (typeof document !== 'undefined') {
  new MutationObserver(() => { document.querySelectorAll('.ccIdea .ccView').forEach(wire); }).observe(document.body, { childList: true, subtree: true });
  // Поля блока «Расчёт на вашу сумму» влияют на график: впишите цену, и линия встанет на место. Пустые поля возвращают рекомендацию.
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (!t || (t.id !== 'tpMyStop' && t.id !== 'tpMyTp')) return;
    const a = parseFloat(String(($('tpMyStop') || {}).value || '').replace(',', '.')), b = parseFloat(String(($('tpMyTp') || {}).value || '').replace(',', '.'));
    document.querySelectorAll('.ccIdea .ccView').forEach((view) => {
      const s = states.get(view), r = geoOf(view); if (!s || !r) return;
      s.mine = a > 0 || b > 0 ? { stop: a > 0 ? a : r.g.stop, tp: b > 0 ? b : r.g.tp } : null;
      paint(view);
    });
  });
}
