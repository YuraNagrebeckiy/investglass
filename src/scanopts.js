// Выбор стиля отбора и эшелонов акций в окне «Общего анализа» (строка под «Анализировать»). Значения хранятся на устройстве (ig_scan_style, ig_stock_lv) и применяются при следующем просмотре (overview.js universe).
// После смены окно помечает список устаревшим и предлагает «Просканировать заново».
import { STYLES, readStyle, saveStyle, readLevels, saveLevels, LEVELS_ALL } from './engine/scanplan.js';
import './scanfunnelui.js';

const $ = (id) => document.getElementById(id);
const stale = () => window.dispatchEvent(new CustomEvent('ig-profiles', { detail: { cls: 'scan' } }));

function inject() {
  const row = $('ogC');
  if (!row || $('ogScan')) return;
  const cur = readStyle(localStorage), lv = readLevels(localStorage);
  const w = document.createElement('div');
  w.id = 'ogScan';
  w.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin:6px 0';
  const opts = Object.entries(STYLES).map(([k, s]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${s.label}</option>`).join('');
  const boxes = LEVELS_ALL.map((n) => `<label style="display:inline-flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-lv="${n}"${lv.includes(n) ? ' checked' : ''}> ${n} эшелон</label>`).join('');
  w.innerHTML = `<label style="display:inline-flex;gap:6px;align-items:center;font-size:13px">Стиль отбора: <select id="ogStyle">${opts}</select></label><span class="hint" id="ogStyleNote" style="margin:0"></span><span class="hint" style="margin:0">Акции:</span>${boxes}<button class="mini" id="ogAllStocks" type="button">Все акции MOEX</button>`;
  row.insertAdjacentElement('afterend', w);
  const note = () => { const s = STYLES[readStyle(localStorage)]; $('ogStyleNote').textContent = s.note + '. Порог оборота меняет только список активов, правила допуска к входу остаются теми же.'; };
  note();
  $('ogStyle').onchange = (e) => { saveStyle(localStorage, e.target.value); note(); stale(); };
  w.addEventListener('change', (e) => {
    if (!e.target.dataset || !e.target.dataset.lv) return;
    const sel = [...w.querySelectorAll('[data-lv]')].filter((x) => x.checked).map((x) => +x.dataset.lv);
    const saved = saveLevels(localStorage, sel);
    w.querySelectorAll('[data-lv]').forEach((x) => { x.checked = saved.includes(+x.dataset.lv); });
    stale();
  });
  $('ogAllStocks').onclick = () => {
    saveLevels(localStorage, LEVELS_ALL);
    w.querySelectorAll('[data-lv]').forEach((x) => { x.checked = true; });
    stale();
  };
}

if (typeof document !== 'undefined') new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
