// Ваши стоп и тейк до входа на графике окна актива. Рекомендация приложения остаётся на графике линиями «План: стоп» и «План: тейк»:
// потяните любую из них, и появятся ваши линии «Мой стоп» и «Мой тейк». Они подставятся в форму входа (entryplan.js), а рекомендация запишется в журнал отдельно.
// Работает только до входа: у открытой позиции стоп и тейк двигаются отдельной формой с причиной (stopmove.js).
import { readPlan, openPositions } from './entrylines.js';
import { assetKey } from './draw.js';
import { checkLevels } from './engine/levels.js';
import * as journal from './journal.js';

const $ = (id) => document.getElementById(id);
const px = (x) => String(+(+x).toPrecision(7));
let ov = null, cur = null;

const keyOf = () => { const k = assetKey(); return k ? k.market + ':' + k.id : null; };
export function getPlanOverride(dir) { const key = keyOf(); return ov && key && ov.key === key && (!dir || ov.dir === dir) ? { ...ov } : null; }
export function clearPlanOverride() { ov = null; if (cur) cur.sig = ''; }

function ctx() {
  const k = assetKey(); if (!k) return null;
  const plan = readPlan(); if (!plan) return null;
  if (openPositions(journal.all(), k).length) return null;
  return { k, plan };
}
function levelsNow(c) {
  const o = getPlanOverride(c.plan.dir);
  return { stop: o ? o.stop : c.plan.s, tp: o ? o.tp : c.plan.t, reco: { stop: c.plan.s, tp: c.plan.t }, mine: !!o };
}

const HINT = 'До входа можно потянуть линии «План: стоп» и «План: тейк». Ваши линии «Мой стоп» и «Мой тейк» подставятся в форму входа, рекомендация приложения останется на графике и запишется в журнал отдельно. После входа стоп и тейк тоже можно двигать, начальные уровни сохранятся.';

function paint(st) {
  if (!st.el.isConnected) { clearInterval(st.timer); if (cur === st) cur = null; return; }
  if (ov && ov.key !== keyOf()) ov = null;
  const c = ctx(), o = c ? getPlanOverride(c.plan.dir) : null;
  let h = $('plHint');
  if (!c) { if (h) h.remove(); } else {
    if (!h) { st.el.insertAdjacentHTML('afterend', '<p class="hint" id="plHint"></p>'); h = $('plHint'); }
    const msg = st.msg && Date.now() - st.msgAt < 6000 ? st.msg : '';
    const text = msg || HINT;
    if (h.textContent !== text) h.textContent = text;
  }
  const sig = JSON.stringify([o, c && [c.plan.s, c.plan.t, c.plan.dir]]);
  if (sig === st.sig) return;
  st.sig = sig;
  st.lines.forEach((l) => { try { st.series.removePriceLine(l); } catch { /* уже удалена */ } });
  st.lines = [];
  if (o) {
    st.lines.push(st.series.createPriceLine({ price: o.stop, color: '#A94841', lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: 'Мой стоп' }));
    st.lines.push(st.series.createPriceLine({ price: o.tp, color: '#3F7052', lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: 'Мой тейк' }));
  }
}

function attach(st) {
  const { el, chart, series } = st;
  if (!el || el.__igPlan) return; el.__igPlan = true;
  const yOf = (e) => (e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY) - el.getBoundingClientRect().top;
  const hit = (y) => {
    const c = ctx(); if (!c) return null;
    const L = levelsNow(c);
    for (const [kind, p] of [['stop', L.stop], ['tp', L.tp], ['stop', L.reco.stop], ['tp', L.reco.tp]]) {
      const yy = series.priceToCoordinate(p);
      if (yy != null && Math.abs(yy - y) <= 10) return { c, kind, from: p };
    }
    return null;
  };
  let drag = null;
  const stopEv = (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
  const down = (e) => {
    if (e.type === 'pointerdown' && e.button > 0) return;
    const h = hit(yOf(e)); if (!h) return;
    stopEv(e);
    if (drag) return;
    if (e.type === 'pointerdown') { try { el.setPointerCapture(e.pointerId); } catch { /* захват недоступен */ } }
    drag = { ...h, to: h.from, line: series.createPriceLine({ price: h.from, color: h.kind === 'stop' ? '#A94841' : '#3F7052', lineWidth: 2, lineStyle: 1, axisLabelVisible: true, title: (h.kind === 'stop' ? 'Мой стоп' : 'Мой тейк') + ' (новый)' }) };
    try { chart.applyOptions({ handleScroll: false, handleScale: false }); } catch { /* параметры недоступны */ }
  };
  const move = (e) => {
    if (!drag) { if (e.type === 'pointermove' && e.pointerType === 'mouse') el.style.cursor = hit(yOf(e)) ? 'ns-resize' : ''; return; }
    stopEv(e);
    const p = series.coordinateToPrice(yOf(e));
    if (p > 0) { drag.to = p; try { drag.line.applyOptions({ price: p }); } catch { /* линия удалена */ } }
  };
  const up = (e) => {
    if (!drag) return;
    stopEv(e);
    const d = drag; drag = null;
    try { series.removePriceLine(d.line); } catch { /* уже удалена */ }
    try { chart.applyOptions({ handleScroll: true, handleScale: true }); } catch { /* параметры недоступны */ }
    if (!(Math.abs(d.to - d.from) > Math.abs(d.from) * 1e-6)) return;
    const L = levelsNow(d.c), next = { stop: d.kind === 'stop' ? d.to : L.stop, tp: d.kind === 'tp' ? d.to : L.tp };
    const chk = checkLevels({ dir: d.c.plan.dir, entry: d.c.plan.e, stop: next.stop, tp: next.tp, atr: 1 });
    if (!chk.ok) { st.msg = chk.error + ' Уровень не изменён.'; st.msgAt = Date.now(); return; }
    ov = { key: keyOf(), dir: d.c.plan.dir, stop: +px(next.stop), tp: +px(next.tp) };
    st.msg = `Ваши уровни: стоп ${px(ov.stop)}, тейк ${px(ov.tp)}. Рекомендация: стоп ${px(L.reco.stop)}, тейк ${px(L.reco.tp)}.`; st.msgAt = Date.now();
    try { window.dispatchEvent(new CustomEvent('ig-plan-levels', { detail: ov })); } catch { /* слушатели не обязательны */ }
  };
  for (const [n, f] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['touchstart', down], ['touchmove', move], ['touchend', up]]) el.addEventListener(n, f, { capture: true, passive: false });
}

if (typeof window !== 'undefined') {
  window.addEventListener('ig-chart', (e) => {
    try {
      const { el, chart, series } = e.detail || {};
      if (!el || !series) return;
      if (cur) clearInterval(cur.timer);
      const st = { el, chart, series, lines: [], sig: '', msg: '', msgAt: 0 };
      st.timer = setInterval(() => { try { paint(st); } catch { /* график закрыт */ } }, 600);
      cur = st;
      attach(st);
    } catch { /* график без нужных методов */ }
  });
}
