// Подключает связь журнала со счётом: каждые 2 секунды проверяет записи журнала и проводит покупки и закрытия через общее хранилище.
// Каждые 60 секунд проверяет открытые сделки по свечам и сам закрывает сработавшие по тейку или стопу (работает и за время, пока страница была закрыта).
// Видимость вкладки не влияет: проверка идёт и в фоновой вкладке. Ограничения браузера остаются: в фоновой вкладке таймеры замедляются до раза в минуту, а мобильные браузеры могут заморозить или выгрузить скрытую вкладку.
// При возвращении на вкладку проверка запускается сразу. Результат (плюс или минус и сумма) показывается окном поверх всего экрана. Здесь же обновляются цены открытых позиций для «Кабинета».
import * as journal from './journal.js';
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { candlesSince } from './data/okxdeep.js';
import { store } from './ledgerstore.js';
import { reconcile } from './engine/jledger.js';
import { autoOutcome, autoText } from './engine/autoclose.js';
import { scanOutcome } from './engine/trade.js';
import { notify } from './alerts.js';
import { play } from './ui.js';

export const tradePrices = {};
const JK = 'ig_journal';
const write = (a) => localStorage.setItem(JK, JSON.stringify(a));
const patch = (id, fn) => { const a = journal.all(), r = a.find((x) => x.id === id); if (r) { fn(r); write(a); } return r; };

// Окно поверх всего экрана: тейк или стоп сработали, сделка закрыта, деньги на счёте.
const queue = [];
function popup(w) {
  queue.push(w);
  if (document.getElementById('autoPop')) return;
  const next = () => {
    const x = queue.shift(); if (!x) return;
    const ov = document.createElement('div');
    ov.id = 'autoPop';
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:14px';
    const col = x.plus ? '#3F7052' : '#A94841';
    ov.innerHTML = `<div style="background:var(--bg,#fff);color:var(--txt,#111);border-radius:20px;padding:18px;max-width:440px;width:100%;box-shadow:0 12px 44px rgba(0,0,0,.5);border-top:6px solid ${col}"><h3 style="margin:0 0 8px"></h3><p style="margin:0 0 14px"></p><button class="btn" id="autoPopX">Понятно</button></div>`;
    ov.querySelector('h3').textContent = (x.tp ? '✅ ' : '⛔ ') + x.title;
    ov.querySelector('p').textContent = x.text;
    document.body.appendChild(ov);
    try { play(x.tp ? 'deal' : 'reversal'); } catch { /* звук выключен */ }
    ov.querySelector('#autoPopX').onclick = () => { ov.remove(); next(); };
  };
  next();
}

function showAuto() {
  for (const r of journal.all()) {
    if (!r.auto || r.autoShown || r.status !== 'closed' || !(r.ledger && r.ledger.closed)) continue;
    patch(r.id, (x) => { x.autoShown = true; });
    const w = autoText(r, r.auto, journal.resultOf(r));
    popup(w); notify(w.title, w.text, r.auto === 'tp' ? 'deal' : 'reversal');
  }
}

function tick() {
  if (!store) return;
  const r = reconcile({ store, read: journal.all, write, resultOf: journal.resultOf, feeRateOf: journal.feeRateOf });
  if (r.rejected.length) { try { const old = JSON.parse(localStorage.getItem('ig_journal_rejected')) || []; localStorage.setItem('ig_journal_rejected', JSON.stringify([...r.rejected.map((m) => m.rec), ...old].slice(0, 50))); } catch { /* архив недоступен */ } }
  for (const m of r.rejected) notify('Покупка не проведена', m.text, 'reversal');
  // Для проведённых сделок тейк и стоп закрывает приложение, поэтому старое напоминание «закройте запись» им не нужно.
  const quiet = journal.all().filter((x) => x.ledger && x.ledger.opened && !x.notified);
  if (quiet.length) { const a = journal.all(); a.forEach((x) => { if (x.ledger && x.ledger.opened && !x.notified) x.notified = 'auto'; }); write(a); }
  showAuto();
  if (r.opened.length || r.closed.length || r.rejected.length) {
    const t = document.getElementById('jTbl'); if (t) { try { journal.render(t); } catch { /* журнал не открыт */ } }
    window.dispatchEvent(new Event('ig-ledger'));
  }
}

let closing = false;
async function autoClose() {
  if (!store || closing) return;
  closing = true;
  try {
    for (const r of journal.all().filter((x) => x.status === 'open' && x.ledger && x.ledger.opened)) {
      try {
        const age = (Date.now() - Date.parse(r.ts)) / 864e5, tf = age <= 10 ? '1h' : '1d';
        // Крипта старше 10 дней: часовые свечи с момента входа (архив OKX), а не дневные, чтобы тейк и стоп определялись точно.
        const cs = r.market === 'crypto' && age > 10 && age <= 90 ? await candlesSince(r.symbol, '1h', Math.floor(Date.parse(r.ts) / 1000)) : await (r.market === 'crypto' ? okx : moex).candles(r.symbol, tf);
        tradePrices[r.symbol] = cs[cs.length - 1].c;
        const o = autoOutcome(r, cs);
        if (!o) continue;
        const cur = journal.all().find((x) => x.id === r.id);
        if (!cur || cur.status !== 'open') continue;
        const so = scanOutcome(r, cs);
        journal.close(r.id, o.price, o.kind === 'tp' ? 'Автоматически закрыто по тейку' : 'Автоматически закрыто по стопу', null, { mfe: so.mfe, mae: so.mae, at: o.at });
        patch(r.id, (x) => { x.auto = o.kind; x.exitTs = new Date(o.at).toISOString(); });
      } catch { /* нет данных по этой бумаге: проверим в следующий раз */ }
    }
  } finally { closing = false; }
  tick();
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
  setInterval(autoClose, 60000); setTimeout(autoClose, 5000);
  setInterval(refreshPrices, 60000); setTimeout(refreshPrices, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { autoClose(); refreshPrices(); } });
  window.addEventListener('ig-journal', tick);
}
