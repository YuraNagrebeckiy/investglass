// Автоторговля в «Кабинете»: блок над журналом сделок. Показ строится общим модулем autohtml.js (только чтение), сверху таблица наблюдения за сигналами (autowatch.js).
import { autoHtml } from './autohtml.js';
import { watchHtml } from './autowatch.js';

const $ = (id) => document.getElementById(id);
let busy = false, loadedAt = 0;

async function draw(force) {
  const box = $('cabAuto');
  if (!box || busy || (!force && Date.now() - loadedAt < 4000)) return;
  busy = true;
  try { const html = (await watchHtml().catch(() => '')) + (await autoHtml()); loadedAt = Date.now(); if ($('cabAuto')) $('cabAuto').innerHTML = `<h3>Автоторговля в кабинете</h3><p class="hint">Все автоматические сделки по каждому рынку. Торговля виртуальная: деньги не настоящие, ордера на биржи не отправляются. Те же сделки есть в «Журнале сделок» с пометкой «авто».</p>${html}`; }
  catch (e) { if ($('cabAuto')) $('cabAuto').innerHTML = `<h3>Автоторговля в кабинете</h3><p class="hint">Не удалось показать: ${String(e.message).replace(/[<>&]/g, '')}</p>`; }
  finally { busy = false; }
}
function inject() {
  const sec = $('cabinet');
  if (!sec || $('cabAuto')) return;
  const box = document.createElement('div');
  box.id = 'cabAuto'; box.className = 'card glass';
  const j = $('cabJ');
  if (j) j.insertAdjacentElement('beforebegin', box); else sec.appendChild(box);
  box.innerHTML = '<h3>Автоторговля в кабинете</h3><p class="hint">Загружаю…</p>';
  draw(true);
}
function attach() {
  const sec = $('cabinet');
  if (!sec) return false;
  if (!sec.__ca) { sec.__ca = true; new MutationObserver(inject).observe(sec, { childList: true }); }
  inject();
  return true;
}
if (typeof document !== 'undefined') {
  if (!attach()) { const mo = new MutationObserver(() => { if (attach()) mo.disconnect(); }); mo.observe(document.body, { childList: true, subtree: true }); }
  window.addEventListener('ig-ledger', () => draw(false));
  setInterval(() => { const s = $('cabinet'); if (s && s.classList.contains('on') && !document.hidden) draw(false); }, 15000);
}
