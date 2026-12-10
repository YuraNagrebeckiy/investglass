// Плашка внизу страницы: «Возможно, вышел новый отчёт». Берёт data/report-alerts.json (его пишет задание GitHub) и сверяет с датой отчёта в data/fundamentals.json.
// Скрытое оповещение запоминается на устройстве; после обновления отчёта в файле оно исчезает само.
import { visibleAlerts } from './engine/reportwatch.js';

const KEY = 'ig_report_seen';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const getJ = (p) => fetch(p, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const seenList = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const markSeen = (url) => { try { localStorage.setItem(KEY, JSON.stringify([...new Set([...seenList(), url])].slice(-50))); } catch { /* нет места */ } };

function draw(list, funds) {
  let bar = document.getElementById('raBar');
  if (!list.length) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'raBar'; bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:50;max-height:40vh;overflow:auto;padding:10px 12px;border-radius:14px;background:#fff7e0;color:#3a2d00;border:1px solid #e0b84a;box-shadow:0 4px 16px rgba(0,0,0,.25);font-size:14px';
    document.body.appendChild(bar);
    bar.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-seen]') : null;
      if (!b) return;
      markSeen(b.dataset.seen); b.closest('.raItem').remove();
      if (!bar.querySelector('.raItem')) bar.remove();
    });
  }
  bar.innerHTML = '<b>Возможно, вышел новый отчёт</b>' + list.map((a) => {
    const f = funds[a.id] || {};
    return `<div class="raItem" style="margin-top:6px"><b>${esc(f.name || a.id)}</b>: <a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.title)}</a> <small>(${esc(a.source)}, ${esc(String(a.date).slice(0, 10))})</small>. В приложении данные за период «${esc(f.period || '—')}». <button type="button" data-seen="${esc(a.url)}" style="margin-left:4px">Скрыть</button></div>`;
  }).join('');
}

(async () => {
  if (typeof document === 'undefined') return;
  const [al, fu] = await Promise.all([getJ('data/report-alerts.json'), getJ('data/fundamentals.json')]);
  if (!al || !fu || !fu.items) return;
  draw(visibleAlerts(al.alerts, fu.items, seenList()), fu.items);
})();
