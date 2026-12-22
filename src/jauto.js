// Автоматические сделки на вкладке «Журнал»: блок под таблицей ручных записей. Ручной журнал (journal.js) и его таблица не изменяются, строки не добавляются в неё, поэтому нумерация записей при нажатии не сдвигается.
// Сверху таблица наблюдения за сигналами (autowatch.js).
import { autoHtml } from './autohtml.js';
import { watchHtml } from './autowatch.js';

const $ = (id) => document.getElementById(id);
let busy = false, loadedAt = 0;

async function draw(force) {
  const box = $('jAuto');
  if (!box || busy || (!force && Date.now() - loadedAt < 4000)) return;
  busy = true;
  try { const html = (await watchHtml().catch(() => '')) + (await autoHtml()); loadedAt = Date.now(); if ($('jAuto')) $('jAuto').innerHTML = `<h3>Автоматические сделки (автоторговля)</h3><p class="hint">Таблица выше это ваши ручные записи. Здесь сделки, которые открыла и закрыла виртуальная автоторговля: деньги не настоящие, ордера на биржи не отправляются. Подробности по каждой есть в «Кабинете», в «Журнале сделок».</p>${html}`; }
  catch (e) { if ($('jAuto')) $('jAuto').innerHTML = `<h3>Автоматические сделки (автоторговля)</h3><p class="hint">Не удалось показать: ${String(e.message).replace(/[<>&]/g, '')}</p>`; }
  finally { busy = false; }
}
function inject() {
  const t = $('jTbl');
  if (!t || $('jAuto')) return !!$('jAuto');
  const box = document.createElement('div');
  box.id = 'jAuto'; box.className = 'card glass'; box.style.marginTop = '12px';
  box.innerHTML = '<h3>Автоматические сделки (автоторговля)</h3><p class="hint">Загружаю…</p>';
  (t.closest('.scroll') || t.closest('table') || t).insertAdjacentElement('afterend', box);
  draw(true);
  return true;
}
if (typeof document !== 'undefined') {
  if (!inject()) { const mo = new MutationObserver(() => { if (inject()) mo.disconnect(); }); mo.observe(document.body, { childList: true, subtree: true }); }
  window.addEventListener('ig-ledger', () => draw(false));
  window.addEventListener('ig-journal', () => draw(false));
  setInterval(() => { inject(); if (!document.hidden && $('jAuto') && $('jAuto').offsetParent !== null) draw(false); }, 15000);
}
