// Подключает связь журнала со счётом: каждые 2 секунды проверяет записи журнала и проводит покупки и закрытия через общее хранилище.
// Здесь же обновляются цены открытых позиций для «Кабинета» (раз в 30 секунд, пока страница открыта).
import * as journal from './journal.js';
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { store } from './ledgerstore.js';
import { reconcile } from './engine/jledger.js';
import { notify } from './alerts.js';

export const tradePrices = {};
const write = (a) => localStorage.setItem('ig_journal', JSON.stringify(a));

function tick() {
  if (!store) return;
  const r = reconcile({ store, read: journal.all, write, resultOf: journal.resultOf, feeRateOf: journal.feeRateOf });
  if (r.rejected.length) { try { const old = JSON.parse(localStorage.getItem('ig_journal_rejected')) || []; localStorage.setItem('ig_journal_rejected', JSON.stringify([...r.rejected.map((m) => m.rec), ...old].slice(0, 50))); } catch { /* архив недоступен */ } }
  for (const m of r.rejected) notify('Покупка не проведена', m.text, 'reversal');
  if (r.opened.length || r.closed.length || r.rejected.length) {
    const t = document.getElementById('jTbl'); if (t) { try { journal.render(t); } catch { /* журнал не открыт */ } }
    window.dispatchEvent(new Event('ig-ledger'));
  }
}

let pricing = false;
async function refreshPrices() {
  if (!store || pricing) return;
  pricing = true;
  try {
    const open = [];
    for (const b of store.read().brokers) for (const p of Object.values(b.positions || {})) open.push(p);
    for (const p of open) {
      try {
        const cs = await (p.market === 'crypto' ? okx : moex).candles(p.symbol, '1h');
        if (cs && cs.length) tradePrices[p.symbol] = cs[cs.length - 1].c;
      } catch { /* цена не получена: позиция оценивается по марже */ }
    }
    if (open.length) window.dispatchEvent(new Event('ig-ledger'));
  } finally { pricing = false; }
}

if (typeof window !== 'undefined') {
  setInterval(tick, 2000); setTimeout(tick, 1200);
  setInterval(refreshPrices, 30000); setTimeout(refreshPrices, 3000);
  window.addEventListener('ig-journal', tick);
}
