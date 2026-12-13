// Форма входа «Параметры сделки» (вкладка «Анализ»): подставляет ваши линии «Мой стоп» и «Мой тейк» с графика и пишет в журнал рекомендацию приложения отдельно
// от ваших уровней (поле levels записи). Саму форму и расчёт (entry.js) не меняет: следит за появлением окна и за кнопкой «Записать в журнал» или «Купить».
import { getPlanOverride, clearPlanOverride } from './planlevels.js';
import { levelsRecord } from './engine/levels.js';
import { assetKey } from './draw.js';
import { readPlan } from './entrylines.js';

const $ = (id) => document.getElementById(id);
const px = (x) => String(+(+x).toPrecision(7));
const dirOf = (m) => { const b = m.querySelector('#enDir .on'); return b && b.dataset.d === 'short' ? 'short' : 'long'; };
const states = new WeakMap();
const fire = (el) => el.dispatchEvent(new Event('input', { bubbles: true }));

function wire(m) {
  if (states.has(m)) return;
  const stop = m.querySelector('#enStop'), tp = m.querySelector('#enTp');
  if (!stop || !tp) return;
  const st = { reco: null, applied: false };
  states.set(m, st);
  const note = document.createElement('p');
  note.className = 'hint'; note.id = 'enLvNote';
  (stop.closest('.two') || stop.parentElement).after(note);
  const sync = () => {
    st.reco = { stop: +stop.value, tp: +tp.value };
    const ov = getPlanOverride(dirOf(m));
    st.applied = false;
    if (ov) { stop.value = px(ov.stop); tp.value = px(ov.tp); fire(stop); fire(tp); st.applied = true; }
    note.textContent = (st.applied ? 'Стоп и тейк взяты из ваших линий на графике. ' : 'Стоп и тейк можно изменить. ')
      + `Рекомендация приложения: стоп ${px(st.reco.stop)}, тейк ${px(st.reco.tp)}. Она запишется в журнал отдельно от ваших уровней, чтобы потом было видно, чем вход отличался от идеи.`;
  };
  sync();
  const dir = m.querySelector('#enDir');
  if (dir) dir.addEventListener('click', () => setTimeout(sync, 0));
}

function patchRecord(symbol, lv, tries) {
  let a = [];
  try { a = JSON.parse(localStorage.getItem('ig_journal')) || []; } catch { /* журнал недоступен */ }
  const r = a.find((x) => x.symbol === symbol && x.status === 'open' && !x.levels && Date.now() - x.id < 30000);
  if (r) { r.levels = lv; try { localStorage.setItem('ig_journal', JSON.stringify(a)); clearPlanOverride(); } catch { /* нет места */ } return; }
  if (tries > 0) setTimeout(() => patchRecord(symbol, lv, tries - 1), 1200);
}

if (typeof document !== 'undefined') {
  new MutationObserver(() => { const m = $('enMod'); if (m) wire(m); }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || t.id !== 'enGo') return;
    const m = $('enMod'), st = m && states.get(m), k = assetKey();
    if (!st || !k || !st.reco) return;
    const stop = +($('enStop') || {}).value, tp = +($('enTp') || {}).value, pl = readPlan();
    if (!(stop > 0) || !(tp > 0)) return;
    const lv = levelsRecord({ dir: dirOf(m), entry: pl ? pl.e : NaN, atr: NaN, reco: st.reco, actual: { stop, tp } });
    setTimeout(() => patchRecord(k.id, lv, 5), 900);
  }, true);
}
