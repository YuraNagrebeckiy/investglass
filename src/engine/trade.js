export function scanOutcome(rec, cs) {
  const d = rec.dir === 'short' ? -1 : 1, t0 = Date.parse(rec.ts) / 1000;
  const dur = cs.length > 1 ? cs[1].t - cs[0].t : 3600;
  const bars = cs.filter((c) => c.t + dur > t0);
  const at = levelsFn(rec);
  let mfe = 0, mae = 0, status = 'open', hitT = null, hitPrice = null;
  for (const c of bars) {
    const fav = d === 1 ? c.h : c.l, adv = d === 1 ? c.l : c.h;
    mfe = Math.max(mfe, d * (fav - rec.price) / rec.price);
    mae = Math.min(mae, d * (adv - rec.price) / rec.price);
    const lv = at(c.t);
    const stopHit = d === 1 ? c.l <= lv.stop : c.h >= lv.stop, tpHit = d === 1 ? c.h >= lv.tp : c.l <= lv.tp;
    if (stopHit) { status = 'stop'; hitT = c.t; hitPrice = lv.stop; break; }
    if (tpHit) { status = 'tp'; hitT = c.t; hitPrice = lv.tp; break; }
  }
  const last = bars.length ? bars[bars.length - 1] : cs[cs.length - 1];
  return { status, hitT, hitPrice, mfe, mae, last: last ? last.c : rec.price, lastT: last ? last.t : t0 };
}

// Уровни стопа и тейка, действовавшие в момент tSec (секунды): начальные, затем каждое ручное движение из rec.moves со своего времени.
// Движение действует на свечи, которые начались не раньше него; свеча, внутри которой стоп передвинули, проверяется по прежнему уровню:
// так передвинутый стоп не может задним числом «сработать» на свече, где его ещё не было. Без истории движений берутся текущие stop и tp записи.
export function levelsFn(rec) {
  const mv = (rec.moves || []).filter((m) => m && (m.kind === 'stop' || m.kind === 'tp') && Number.isFinite(Date.parse(m.ts)) && +m.to > 0).sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  if (!mv.length) return () => ({ stop: +rec.stop, tp: +rec.tp });
  const first = (k) => { const m = mv.find((x) => x.kind === k); return m && +m.from > 0 ? +m.from : null; };
  const init = { stop: rec.stop0 != null ? +rec.stop0 : first('stop') ?? +rec.stop, tp: rec.tp0 != null ? +rec.tp0 : first('tp') ?? +rec.tp };
  return (tSec) => {
    const lv = { ...init };
    for (const m of mv) { if (Date.parse(m.ts) / 1000 <= tSec) lv[m.kind] = +m.to; else break; }
    return lv;
  };
}

// Число ночей между входом и выходом: считаются календарные сутки по московскому времени (брокеры берут плату и за выходные).
export const nightsBetween = (startMs, endMs) => { const day = (t) => Math.floor((t + 3 * 3600e3) / 864e5); return Math.max(0, day(endMs) - day(startMs)); };

export function tradePnl(rec, exitPrice, endTs, o = {}) {
  const d = rec.dir === 'short' ? -1 : 1, qty = rec.qty, entry = rec.price, lev = rec.lev || 1;
  const notional = qty * entry, margin = notional / lev;
  const gross = d * (exitPrice - entry) * qty;
  const fees = (o.feeRate ?? rec.feeRate ?? 0) * (entry + exitPrice) * qty;
  const days = Math.max(0, (endTs - Date.parse(rec.ts)) / 864e5);
  let financing = 0;
  if (rec.inst === 'swap') financing = Math.abs(o.fundingRate8h || 0) * 3 * days * notional;
  else if (lev > 1) {
    const base = d === 1 ? notional - margin : notional;
    const daily = rec.market === 'crypto' ? o.borrowDaily || 0 : (o.marginYear ?? 0.2) / 365;
    financing = base * daily * days;
  } else if (rec.carryPerNight > 0) financing = rec.carryPerNight * nightsBetween(Date.parse(rec.ts), endTs);
  const net = gross - fees - financing;
  return { gross, fees, financing, net, margin, notional, pctMargin: (net / margin) * 100, pctPrice: d * (exitPrice / entry - 1) * 100, days };
}

export function dailySeries(rec, daily, endTs, o = {}) {
  const t0 = Date.parse(rec.ts) / 1000, end = endTs / 1000, rows = [];
  for (const c of daily) {
    if (c.t + 86400 <= t0 || c.t > end) continue;
    const at = Math.min((c.t + 86400) * 1000, endTs), price = at >= endTs && o.exitPrice != null ? o.exitPrice : c.c;
    const p = tradePnl(rec, price, at, o);
    rows.push({ date: new Date(c.t * 1000).toISOString().slice(0, 10), close: price, net: p.net, pct: p.pctMargin, financing: p.financing });
  }
  return rows;
}
