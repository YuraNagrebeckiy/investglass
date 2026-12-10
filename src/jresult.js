// Блок «Результат» в окне записи журнала: прибыль или убыток в деньгах относительно внесённых сумм и заметки.
import * as journal from './journal.js';
import { esc } from './util/esc.js';

const $ = (id) => document.getElementById(id);
let curId = null;

document.addEventListener('click', (e) => {
  const tbl = $('jTbl'), card = $('alCard');
  if (tbl && tbl.contains(e.target) && !e.target.closest('button')) {
    const tr = e.target.closest('tr'), i = [...tbl.rows].indexOf(tr) - 1, rec = i >= 0 ? journal.all()[i] : null;
    curId = rec ? rec.id : null;
  } else if (card && card.contains(e.target)) curId = null;
}, true);

const nowPrice = () => {
  const t = (($('jvNow') || {}).textContent || '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : null;
};
const nf = (x, d = 2) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x);

function html(rec) {
  const closed = rec.status === 'closed', d = rec.dir === 'short' ? -1 : 1;
  const price = closed ? +rec.exit : nowPrice();
  const res = price != null ? journal.resultOf(rec, price, closed ? Date.parse(rec.exitTs) : Date.now()) : null;
  if (!res) return '';
  const win = res.net > 0, lose = res.net < 0, cur = res.cur;
  const head = closed
    ? `Сделка закрыта по ${nf(price, 6)}: ${win ? 'прибыль' : lose ? 'убыток' : 'ноль'} ${journal.sgn(res.net)} ${cur}`
    : `Если закрыть сейчас по ${nf(price, 6)}: ${win ? 'прибыль' : lose ? 'убыток' : 'ноль'} ${journal.sgn(res.net)} ${cur}`;
  const how = !closed ? '' : d * (price - +rec.tp) >= 0 ? 'Цель достигнута.' : d * (price - +rec.stop) <= 0 ? 'Закрыта по стопу или хуже.' : 'Закрыта вручную до цели и до стопа.';
  const parts = [];
  if (res.pctEquity != null) parts.push(`${journal.sgn(res.pctEquity)}% от капитала ${nf(res.equity, 0)} ${cur}`);
  if (res.pctInvested != null) parts.push(`${journal.sgn(res.pctInvested)}% от суммы, вложенной в сделку (${nf(res.margin, 2)} ${cur})`);
  const notes = [];
  if (rec.planNote) notes.push(`<li><b>План:</b> ${esc(rec.planNote)}</li>`);
  if (rec.exitNote) notes.push(`<li><b>При закрытии:</b> ${esc(rec.exitNote)}</li>`);
  return `<div class="jw-v ${win ? 'ok' : lose ? 'bad' : 'open'}">${esc(head)}</div>
  <p>${esc([how, parts.join('; ')].filter(Boolean).join(' '))}</p>
  <p class="hint">Расчёт после комиссий, без funding и платы за заём, до налога. Налог и детали по целям и стопам ниже в таблице.</p>${notes.length ? `<ul>${notes.join('')}</ul>` : ''}`;
}

function update() {
  const body = $('jvBody'), sh = $('jvSheet');
  const old = $('jrBox');
  if (!body || !sh || sh.hidden || curId == null) { if (old) old.remove(); return; }
  const rec = journal.all().find((x) => x.id === curId);
  const h = rec ? html(rec) : '';
  if (!h) { if (old) old.remove(); return; }
  if (old) { if (old.dataset.h !== h) { old.innerHTML = h; old.dataset.h = h; } return; }
  const box = document.createElement('div');
  box.id = 'jrBox'; box.dataset.h = h; box.innerHTML = h;
  body.parentNode.insertBefore(box, body);
}

new MutationObserver(update).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
