// Общий показ автоторговли для «Кабинета» и вкладки «Журнал»: счёт по каждому рынку, открытые и закрытые автоматические позиции. Только чтение: хранилище виртуальной торговли и кабинет не изменяются.
import { createStore, idbBackend } from './store/simstore.js';
import { store as cab } from './ledgerstore.js';
import { frozenOf } from './engine/cabinetlink.js';
import { TITLE, CURRENCY } from './engine/autocfg.js';
import { summarize, openRow, closedRow } from './engine/autoview.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const sg = (x, d = 2) => (Number.isFinite(x) ? (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4)) : '—');
const when = (ms) => (ms > 0 ? new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const cls = (x) => (x > 0 ? 'good' : x < 0 ? 'bad' : '');
const stores = {};
const store = (c) => (stores[c] ||= createStore(idbBackend('investglass-sim-' + c)));

async function section(c) {
  let acc = null, ps = [];
  try { acc = await store(c).getAccount(); ps = await store(c).listPositions(); } catch { return `<p class="hint"><b>${TITLE[c]}:</b> хранилище автоторговли недоступно.</p>`; }
  const cur = CURRENCY[c];
  if (!acc && !ps.length) return `<p class="hint"><b>${TITLE[c]}:</b> счёта автоторговли нет: она не включалась по этому рынку или ещё не открывала сделок.</p>`;
  let fz = null; try { fz = frozenOf(cab.read(), c); } catch { /* кабинет недоступен */ }
  const v = summarize(acc, ps), open = v.open.map(openRow), closed = v.closed.slice(0, 15).map(closedRow);
  const head = `<p class="hint"><b>${TITLE[c]}</b> (виртуальная), счёт брокера: ${fz ? esc(fz.name) : 'резерв в кабинете не заморожен'}. Выделено ${nf(v.budget)} ${cur}, свободно ${nf(v.free)}, в сделках ${nf(v.invested)} (${open.length} поз.), результат закрытых ${sg(v.realized)} ${cur}${v.n ? ` (${v.wins} из ${v.n} в плюс)` : ''}, комиссии −${nf(v.fees)}.${v.ok === false ? ` <b class="bad">Деньги счёта не сходятся с позициями на ${nf(Math.abs(v.drift))} ${cur}: нужна проверка.</b>` : ''}</p>`;
  const openT = open.length ? `<div class="scroll"><table><tr><th>Актив</th><th>Напр.</th><th>Открыта</th><th>Вход</th><th>Объём</th><th>В сделке</th><th>Стоп</th><th>Тейк</th><th></th></tr>${open.map((r) => `<tr><td>${esc(r.name)} <span class="tag">авто</span></td><td>${r.dir === 'short' ? 'Short' : 'Long'}</td><td>${esc(when(r.at))}</td><td>${px(r.entry)}</td><td>${nf(r.qty, 6)}</td><td>${nf(r.notional)} ${cur}</td><td>${px(r.stop)}</td><td>${px(r.tp)}</td><td>${r.review ? 'проверить' : ''}</td></tr>`).join('')}</table></div>` : '<p class="hint">Открытых автоматических позиций нет.</p>';
  const closedT = closed.length ? `<details><summary>Закрытые автоматические сделки (последние ${closed.length})</summary><div class="scroll"><table><tr><th>Актив</th><th>Напр.</th><th>Вход</th><th>Выход</th><th>Закрыта</th><th>Причина</th><th>Итог</th></tr>${closed.map((r) => `<tr><td>${esc(r.name)} <span class="tag">авто</span></td><td>${r.dir === 'short' ? 'Short' : 'Long'}</td><td>${px(r.entry)}</td><td>${px(r.exit)}</td><td>${esc(when(r.at))}</td><td>${esc(r.reason)}</td><td><b class="${cls(r.net)}">${sg(r.net)} ${cur}</b>${Number.isFinite(r.pnlR) ? ` <small>${sg(r.pnlR)} R</small>` : ''}</td></tr>`).join('')}</table></div></details>` : '';
  return head + openT + closedT;
}
export async function autoHtml() { return (await section('crypto')) + (await section('moex')); }
