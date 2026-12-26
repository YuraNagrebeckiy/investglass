// Общий показ автоторговли для «Кабинета» и вкладки «Журнал»: счёт по каждому рынку, открытые и закрытые автоматические позиции и кнопки скачивания (сделки, решения и отказы, операции кабинета, полная копия).
// Показ только читает хранилище виртуальной торговли и кабинет. Единственное действие: кнопка «Закрыть» у открытой позиции закрывает её по текущей цене (engine/closeone.js), проводит закрытие в кабинете (engine/automirror.js) и отправляет сообщение о выходе в Telegram.
// Закрыть можно на устройстве, где лежит база автоторговли; на другом устройстве позиции этого счёта в базе нет, и кнопки не будет.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { createStore, idbBackend } from './store/simstore.js';
import { store as cab } from './ledgerstore.js';
import { frozenOf } from './engine/cabinetlink.js';
import { TITLE, CURRENCY } from './engine/autocfg.js';
import { summarize, openRow, closedRow } from './engine/autoview.js';
import { closeOne } from './engine/closeone.js';
import { syncMirror } from './engine/automirror.js';
import { notify } from './alerts.js';
import * as X from './engine/autoexport.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const sg = (x, d = 2) => (Number.isFinite(x) ? (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4)) : '—');
const when = (ms) => (ms > 0 ? new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const cls = (x) => (x > 0 ? 'good' : x < 0 ? 'bad' : '');
const stores = {};
const store = (c) => (stores[c] ||= createStore(idbBackend('investglass-sim-' + c)));
const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
function loadCandles(c, tf) {
  if (c.market === 'crypto') return NO_OKX.has(tf) ? Promise.reject(new Error('таймфрейм недоступен')) : okx.candles(c.id, tf, 300);
  if (NO_MOEX.has(tf)) return Promise.reject(new Error('таймфрейм недоступен'));
  if (c.market === 'fx') return moex.fx(c.id.replace('RUB', ''), tf).then((r) => r.candles);
  return moex.candles(c.id, tf);
}

async function section(c) {
  let acc = null, ps = [];
  try { acc = await store(c).getAccount(); ps = await store(c).listPositions(); } catch { return `<p class="hint"><b>${TITLE[c]}:</b> хранилище автоторговли недоступно.</p>`; }
  const cur = CURRENCY[c];
  if (!acc && !ps.length) return `<p class="hint"><b>${TITLE[c]}:</b> счёта автоторговли нет: она не включалась по этому рынку или ещё не открывала сделок.</p>`;
  let fz = null; try { fz = frozenOf(cab.read(), c); } catch { /* кабинет недоступен */ }
  const v = summarize(acc, ps), open = v.open.map(openRow), closed = v.closed.slice(0, 15).map(closedRow);
  const head = `<p class="hint"><b>${TITLE[c]}</b> (виртуальная), счёт брокера: ${fz ? esc(fz.name) : 'резерв в кабинете не заморожен'}. Выделено ${nf(v.budget)} ${cur}, свободно ${nf(v.free)}, в сделках ${nf(v.invested)} (${open.length} поз.), результат закрытых ${sg(v.realized)} ${cur}${v.n ? ` (${v.wins} из ${v.n} в плюс)` : ''}, комиссии −${nf(v.fees)}.${v.ok === false ? ` <b class="bad">Деньги счёта не сходятся с позициями на ${nf(Math.abs(v.drift))} ${cur}: нужна проверка.</b>` : ''}</p>`;
  const openT = open.length ? `<div class="scroll"><table><tr><th>Актив</th><th>Напр.</th><th>Открыта</th><th>Вход</th><th>Объём</th><th>В сделке</th><th>Стоп</th><th>Тейк</th><th></th></tr>${open.map((r, i) => `<tr><td>${esc(r.name)} <span class="tag">авто</span></td><td>${r.dir === 'short' ? 'Short' : 'Long'}</td><td>${esc(when(r.at))}</td><td>${px(r.entry)}</td><td>${nf(r.qty, 6)}</td><td>${nf(r.notional)} ${cur}</td><td>${px(r.stop)}</td><td>${px(r.tp)}</td><td>${r.review ? 'проверить ' : ''}<button class="mini" type="button" data-axclose="${esc(v.open[i].id)}" data-axcls="${c}">Закрыть</button></td></tr>`).join('')}</table></div>` : '<p class="hint">Открытых автоматических позиций нет.</p>';
  const closedT = closed.length ? `<details><summary>Закрытые автоматические сделки (последние ${closed.length})</summary><div class="scroll"><table><tr><th>Актив</th><th>Напр.</th><th>Вход</th><th>Выход</th><th>Закрыта</th><th>Причина</th><th>Итог</th></tr>${closed.map((r) => `<tr><td>${esc(r.name)} <span class="tag">авто</span></td><td>${r.dir === 'short' ? 'Short' : 'Long'}</td><td>${px(r.entry)}</td><td>${px(r.exit)}</td><td>${esc(when(r.at))}</td><td>${esc(r.reason)}</td><td><b class="${cls(r.net)}">${sg(r.net)} ${cur}</b>${Number.isFinite(r.pnlR) ? ` <small>${sg(r.pnlR)} R</small>` : ''}</td></tr>`).join('')}</table></div></details>` : '';
  return head + openT + closedT;
}

let axDays = 7;
const PERIODS = [[7, '7 дней'], [30, '30 дней'], [0, 'всё время']];
const exportBar = () => `<div class="row" style="margin-top:8px;flex-wrap:wrap;gap:6px"><label class="hint" style="margin:0">Скачать за период: <select class="axPeriod">${PERIODS.map(([d, t]) => `<option value="${d}"${d === axDays ? ' selected' : ''}>${t}</option>`).join('')}</select></label><button class="mini" type="button" data-ax="trades">Сделки (CSV)</button><button class="mini" type="button" data-ax="decisions">Решения и отказы (CSV)</button><button class="mini" type="button" data-ax="ops">Операции кабинета (CSV)</button><button class="mini" type="button" data-ax="json">Полная копия (JSON)</button></div><p class="hint">CSV открывается в Excel: разделитель «;», десятичная запятая. «Решения и отказы» показывают, почему автоторговля не вошла в сделку.</p>`;
export async function autoHtml() { return (await section('crypto')) + (await section('moex')) + exportBar(); }

function save(name, text, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime })), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function download(kind) {
  const from = axDays > 0 ? Date.now() - axDays * 864e5 : null, ops = X.opRows(cab.read().ops, from), CSV = 'text/csv;charset=utf-8';
  if (kind === 'ops') return save(X.fileName('ops'), X.toCsv(X.opCols(), ops), CSV);
  if (kind === 'json') return save(X.fileName('json'), JSON.stringify({ exportedAt: Date.now(), periodDays: axDays, crypto: await store('crypto').exportAll(), moex: await store('moex').exportAll(), cabinetOps: ops }, null, 1), 'application/json');
  const positions = {}, decisions = {};
  for (const c of ['crypto', 'moex']) { positions[c] = await store(c).listPositions(); decisions[c] = await store(c).listDecisions(5000); }
  if (kind === 'trades') return save(X.fileName('trades'), X.toCsv(X.tradeCols(), X.tradeRows(positions, from)), CSV);
  if (kind === 'decisions') return save(X.fileName('decisions'), X.toCsv(X.decisionCols(), X.decisionRows(decisions, from)), CSV);
}
// Принудительное закрытие одной позиции: по текущей цене, затем проводка в кабинете и сообщение о выходе (toast уходит в Telegram).
async function forceClose(c, id) {
  const s = store(c), p = (await s.listPositions()).find((x) => x.id === id && x.status !== 'closed');
  if (!p) throw new Error('позиция уже закрыта или не найдена');
  if (!confirm(`Закрыть ${p.symbol} (${p.dir === 'short' ? 'Short' : 'Long'}) по текущей цене? Результат запишется в кабинет и журнал.`)) return;
  const r = await closeOne(s, id, async (pos) => { const cs = await loadCandles({ market: pos.market, id: pos.symbol }, pos.tf); return cs && cs.length ? cs[cs.length - 1].c : NaN; });
  if (!r.ok) throw new Error(r.text);
  try { await syncMirror(s, cab, c); } catch { /* проводку повторит автоматический синхронизатор кабинета */ }
  notify('Автоторговля: выход', `${p.symbol}: закрыто вручную`, 'reversal');
  setTimeout(() => { window.dispatchEvent(new Event('ig-ledger')); window.dispatchEvent(new Event('ig-journal')); }, 4200);
}
if (typeof document !== 'undefined') {
  document.addEventListener('change', (e) => { const s = e.target; if (s && s.classList && s.classList.contains('axPeriod')) axDays = +s.value; });
  document.addEventListener('click', async (e) => {
    const k = e.target.closest && e.target.closest('[data-axclose]');
    if (k) {
      k.disabled = true;
      try { await forceClose(k.dataset.axcls, k.dataset.axclose); } catch (err) { alert('Не удалось закрыть: ' + err.message); } finally { k.disabled = false; }
      return;
    }
    const b = e.target.closest && e.target.closest('[data-ax]');
    if (!b) return;
    b.disabled = true;
    try { await download(b.dataset.ax); } catch (err) { alert('Не удалось скачать: ' + err.message); } finally { b.disabled = false; }
  });
}
