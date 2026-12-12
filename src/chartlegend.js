// Легенда с галочками под «Графиком идеи» в карточке актива: вход, стоп, тейк, уровни, EMA, свинги, BOS и CHoCH, order block и FVG включаются по отдельности.
// Выбор сохраняется в этом браузере. Под легендой раскрывается пояснение, как каждый слой выглядит и что означает, а в общем справочнике индикаторов появляется тема о слоях графика.
// График перерисовывается кнопками «назад» и «вперёд» самого графика (они компенсируют друг друга), поэтому положение и масштаб остаются прежними.
import { LAYER_DEFS, getLayers, saveLayers } from './engine/layers.js';
import { TOPICS, ORDER } from './learndata.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sw = (c) => `<i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${esc(c)};vertical-align:middle"></i>`;

if (!TOPICS.chartlayers) try {
  TOPICS.chartlayers = {
    title: 'Слои графика идеи',
    short: 'что нарисовано на графике и как это читать',
    what: LAYER_DEFS.map((d) => `${d.name}: ${d.look}`).join(' '),
    read: LAYER_DEFS.map((d) => `${d.name}. ${d.what}`).join(' '),
    use: 'Включайте слои по одному под своей легендой над графиком. Для начала оставьте вход, стоп и тейк, затем добавьте свинги и пробои (BOS и CHoCH) и сравните их с зонами order block и FVG. Если стоп стоит за свингом, а цель до сильной зоны, идея выглядит осмысленно.',
    trap: 'Слоёв много, и на коротком масштабе график превращается в кашу: включайте только нужные. Зоны и пробои считаются по закрытым свечам и показывают прошлое, они не гарантируют, что цена отреагирует на них снова.',
    cfg: 'Свинги подтверждаются пятью свечами, как в проверке структуры. Показываются последние четыре действующие зоны каждого вида, закрытые и пробитые зоны скрыты. Выбор слоёв хранится в этом браузере.',
  };
  if (Array.isArray(ORDER) && !ORDER.includes('chartlayers')) ORDER.push('chartlayers');
} catch { /* справочник не изменяется, легенда работает без него */ }

function legendHtml(layers) {
  const checks = LAYER_DEFS.map((d) => `<label style="display:inline-flex;gap:5px;align-items:center;font-size:13px"><input type="checkbox" data-ly="${d.id}"${layers[d.id] ? ' checked' : ''}> ${sw(d.color)} ${esc(d.name)}</label>`).join('');
  const help = LAYER_DEFS.map((d) => `<li>${sw(d.color)} <b>${esc(d.name)}.</b> ${esc(d.look)} ${esc(d.what)}</li>`).join('');
  return `<div class="ccLegend" style="margin:6px 0"><div style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center"><span class="hint" style="margin:0">Что показывать:</span>${checks}</div>
  <details style="margin-top:4px"><summary class="hint">Что означают линии, зоны и цвета</summary><ul>${help}</ul><p class="hint">Структура рисуется по закрытым свечам тем же алгоритмом, что и проверка отбора. Показываются последние зоны, закрытые и пробитые скрыты. Это прошлое поведение цены, а не прогноз.</p></details></div>`;
}

function redraw(box) {
  const b = box.querySelector('[data-act="back"]'), f = box.querySelector('[data-act="fwd"]');
  if (b && f) { b.click(); f.click(); }
}

function mount(box) {
  if (box.dataset.lg) return;
  box.dataset.lg = '1';
  const tabs = box.querySelector('.ccTabs');
  if (!tabs) return;
  tabs.insertAdjacentHTML('afterend', legendHtml(getLayers()));
  box.querySelector('.ccLegend').addEventListener('change', (e) => {
    const id = e.target && e.target.dataset && e.target.dataset.ly; if (!id) return;
    const cur = getLayers(); cur[id] = !!e.target.checked; saveLayers(cur);
    document.querySelectorAll('.ccLegend [data-ly]').forEach((c) => { c.checked = !!cur[c.dataset.ly]; });
    document.querySelectorAll('.ccIdea').forEach(redraw);
  });
}

if (typeof document !== 'undefined') {
  new MutationObserver(() => { document.querySelectorAll('.ccIdea').forEach(mount); }).observe(document.body, { childList: true, subtree: true });
}
