// Снимок показателей на выходе для закрытых сделок: светофор MACD, EMA и RSI по свечам до момента выхода (engine/exitlights.js).
// Работает в фоне и для автозакрытия, и для закрытия вручную, и для старых сделок, где снимка ещё нет. Не больше трёх попыток на сделку за сеанс, по три сделки за проход.
import * as journal from './journal.js';
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { exitSnapshot } from './engine/exitlights.js';

const tries = new Map();
let busy = false;

async function pass() {
  if (busy) return;
  busy = true;
  try {
    const todo = journal.all().filter((r) => r.status === 'closed' && !r.exitSnapshot && Number.isFinite(Date.parse(r.exitTs)) && (tries.get(r.id) || 0) < 3).slice(0, 3);
    for (const r of todo) {
      tries.set(r.id, (tries.get(r.id) || 0) + 1);
      try {
        const at = Date.parse(r.exitTs), tf = Date.now() - at < 9 * 864e5 ? '1h' : '1d';
        const cs = await (r.market === 'crypto' ? okx : moex).candles(r.symbol, tf);
        const snap = exitSnapshot({ rec: r, candles: cs, exitPrice: r.exit, atMs: at, tf });
        const a = journal.all(), x = a.find((y) => y.id === r.id);
        if (x && !x.exitSnapshot) { x.exitSnapshot = snap; localStorage.setItem('ig_journal', JSON.stringify(a)); }
      } catch { /* нет данных по этой бумаге: попробуем позже */ }
    }
  } finally { busy = false; }
}

if (typeof window !== 'undefined') { setInterval(pass, 20000); setTimeout(pass, 7000); }
