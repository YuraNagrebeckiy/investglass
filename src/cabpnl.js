// Колонка «Сейчас, с комиссиями» в таблице «Открытые сделки» кабинета: результат, если закрыть позицию по текущей цене. Считается тем же расчётом, что и итог закрытой сделки в журнале:
// комиссия за вход и за выход (по ставке записи) и проценты за плечо, если они есть. Под таблицей показан итог по всем открытым сделкам в каждой валюте.
import * as journal from './journal.js';
import { tradePrices } from './jsync.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x);
const sg = (x, d = 2) => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d);
const numOf = (s) => parseFloat(String(s).replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
const cls = (x) => (x > 0 ? 'good' : x < 0 ? 'bad' : '');

function decorate() {
  const sec = $('cabinet');
  if (!sec) return;
  let open = null;
  sec.querySelectorAll('h3').forEach((h) => {
    if (!/^Открытые сделки/.test(h.textContent.trim())) return;
    const wrap = h.nextElementSibling, t = wrap && wrap.querySelector('table');
    if (!t || t.dataset.pnl) return;
    t.dataset.pnl = '1';
    open = open || journal.all().filter((r) => r.status === 'open' && r.ledger && r.ledger.opened);
    const rows = [...t.rows], head = [...rows[0].cells].map((x) => x.textContent.trim()), iDir = head.indexOf('Напр.'), iEnt = head.indexOf('Вход');
    if (iDir < 0 || iEnt < 0) return;
    rows[0].insertAdjacentHTML('beforeend', '<th>Сейчас, с комиссиями</th>');
    const sum = {};
    rows.slice(1).forEach((tr) => {
      const c = tr.cells;
      if (tr.classList.contains('cj-x') || c.length <= iEnt) return;
      const sym = c[0].textContent.replace('▾', '').trim(), dir = /short/i.test(c[iDir].textContent) ? 'short' : 'long', ent = numOf(c[iEnt].textContent);
      const rec = open.filter((r) => r.symbol === sym && (r.dir === 'short' ? 'short' : 'long') === dir).sort((a, b) => Math.abs(a.price - ent) - Math.abs(b.price - ent))[0];
      const px = rec ? tradePrices[rec.symbol] : null, res = rec && px > 0 ? journal.resultOf(rec, px, Date.now()) : null;
      if (!res) { tr.insertAdjacentHTML('beforeend', `<td title="${rec ? 'Текущая цена ещё не получена' : 'Нет записи журнала'}">—</td>`); return; }
      const other = res.gross - res.fees - res.net, tip = `По цене ${nf(px, 6)}: до комиссий ${sg(res.gross)}, комиссии входа и выхода −${nf(res.fees)}${Math.abs(other) > 0.005 ? ', проценты за плечо −' + nf(other) : ''}. Итог ${sg(res.net)} ${res.cur}.`;
      const s = (sum[res.cur] ||= { net: 0, fees: 0, n: 0 }); s.net += res.net; s.fees += res.fees; s.n++;
      tr.insertAdjacentHTML('beforeend', `<td title="${esc(tip)}"><b class="${cls(res.net)}">${esc(sg(res.net) + ' ' + res.cur)}</b>${res.pctInvested != null ? `<br><small class="${cls(res.net)}">${esc(sg(res.pctInvested) + ' % от вложенного')}</small>` : ''}</td>`);
    });
    const parts = Object.entries(sum).map(([cur, s]) => `<b class="${cls(s.net)}">${esc(sg(s.net) + ' ' + cur)}</b> (комиссии −${esc(nf(s.fees))}, сделок ${s.n})`);
    if (parts.length && wrap) wrap.insertAdjacentHTML('afterend', `<p class="hint">Если закрыть все открытые сделки сейчас, с комиссиями входа и выхода: ${parts.join('; ')}. Расчёт ориентировочный, по последней цене.</p>`);
  });
}

function attach() {
  const sec = $('cabinet');
  if (!sec) return false;
  if (!sec.__pnl) { sec.__pnl = true; new MutationObserver(decorate).observe(sec, { childList: true }); }
  decorate();
  return true;
}
if (typeof document !== 'undefined') {
  if (!attach()) { const mo = new MutationObserver(() => { if (attach()) mo.disconnect(); }); mo.observe(document.body, { childList: true, subtree: true }); }
}
