// Расширение окна автоторговли: показ полного журнала решений и выгрузка копии (JSON). Ничего не грузит из сети, только читает хранилища investglass-sim-crypto и investglass-sim-moex.
import { createStore, idbBackend } from './store/simstore.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const CLS = { crypto: 'Крипта', moex: 'Мосбиржа' };
const stores = {};
const store = (c) => (stores[c] ||= createStore(idbBackend('investglass-sim-' + c)));
const when = (ms) => new Date(ms).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'medium' });
const detail = (d) => (d.text ? d.text : typeof d.net === 'number' ? `итог ${d.net.toFixed(2)}` : d.verdict ? `${d.verdict}, сила ${d.strength}, цена ${d.price}` : '');

async function showAll() {
  const box = $('atFull');
  if (!box) return;
  box.textContent = 'Загрузка…';
  let html = '';
  for (const c of Object.keys(CLS)) {
    try {
      const ds = await store(c).listDecisions(500);
      html += `<h4 style="margin:10px 0 4px">${CLS[c]}: журнал решений (${ds.length}, не более 500 последних)</h4>`;
      html += ds.length ? `<div class="scroll"><table><tr><th>Время</th><th>Тип</th><th>Актив</th><th>Подробности</th></tr>${ds.map((d) => `<tr><td>${when(d.at)}</td><td>${esc(d.kind)}</td><td>${esc(String(d.key || '').split(':')[1] || '')}</td><td>${esc(detail(d))}</td></tr>`).join('')}</table></div>` : '<p class="hint">Записей нет</p>';
    } catch (e) { html += `<p class="hint">${CLS[c]}: ${esc(e.message)}</p>`; }
  }
  box.innerHTML = html;
}

async function download() {
  const out = { exportedAt: Date.now(), crypto: await store('crypto').exportAll(), moex: await store('moex').exportAll() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = `autotrade-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function inject() {
  const ov = $('atOv');
  if (!ov || $('atTools') || !ov.firstElementChild) return;
  const d = document.createElement('div');
  d.id = 'atTools';
  d.innerHTML = '<div style="display:flex;gap:8px;margin:10px 0"><button class="mini" id="atAll">Показать весь журнал</button><button class="mini" id="atDl">Скачать копию (JSON)</button></div><div id="atFull"></div>';
  ov.firstElementChild.appendChild(d);
  $('atAll').onclick = showAll;
  $('atDl').onclick = () => download().catch((e) => alert('Не удалось скачать: ' + e.message));
}

if (typeof document !== 'undefined') new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
