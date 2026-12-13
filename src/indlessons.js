// Наглядные уроки внутри «Настроек анализа» и справочника «Как читать индикаторы»: под описанием каждого индикатора появляется рисунок, как он выглядит на графике.
// Рисунки строятся на учебных свечах теми же функциями, что считают сигналы (engine/lessons.js). Вставка не меняет остальной разметки и не повторяется.
import { lesson, LESSON_FN, LESSON_TITLE } from './engine/lessons.js';
import { TOPICS } from './learndata.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const byTitle = {};
for (const k of Object.keys(LESSON_FN)) if (TOPICS[k]) byTitle[TOPICS[k].title] = k;

function html(k) {
  const l = lesson(k);
  return l ? `<div class="ilx" style="margin:8px 0"><p class="hint" style="margin:0 0 4px"><b>${esc(LESSON_TITLE[k])}.</b> Учебные свечи, не реальные цены.</p>${l.svg}<p class="hint">${esc(l.caption)}</p></div>` : '';
}

function run() {
  document.querySelectorAll('.pp-topic:not([data-ilx])').forEach((el) => {
    el.dataset.ilx = '1';
    const b = el.querySelector('p b'), k = b && byTitle[b.textContent.trim()];
    if (k) el.insertAdjacentHTML('beforeend', html(k));
  });
  document.querySelectorAll('#ogOv details:not([data-ilx])').forEach((d) => {
    d.dataset.ilx = '1';
    const b = d.querySelector(':scope > summary > b'), k = b && byTitle[b.textContent.trim()];
    if (k) d.insertAdjacentHTML('beforeend', html(k));
  });
}

if (typeof document !== 'undefined') {
  let queued = false;
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; run(); }); } }).observe(document.body, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
}
