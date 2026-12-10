import { esc } from './util/esc.js';
import { tradePnl } from './engine/trade.js';
import { sealOf, checkSeal } from './engine/lock.js';

const K = 'ig_journal';
export const all = () => { try { return JSON.parse(localStorage.getItem(K)) || []; } catch { return []; } };
const save = (a) => localStorage.setItem(K, JSON.stringify(a));

export function add(e) {
  const a = all();
  const rec = { id: Date.now(), ts: new Date().toISOString(), status: 'open', ...e };
  if (rec.locked) rec.seal = sealOf(rec);
  a.unshift(rec); save(a); return rec;
}

export function close(id, exit, note, snapshot) {
  const a = all(), r = a.find((x) => x.id === id);
  if (!r) return;
  const d = r.dir === 'short' ? -1 : 1;
  const risk = Math.abs(r.price - r.stop) || 1;
  Object.assign(r, { status: 'closed', exit, exitTs: new Date().toISOString(), exitNote: note, exitSnapshot: snapshot, pnlR: (d * (exit - r.price)) / risk, pnlPct: d * (exit / r.price - 1) * 100 });
  save(a);
}

// Исправление цены выхода у уже закрытой сделки: время закрытия остаётся, добавляется отметка об исправлении.
export function fixExit(id, exit, note) {
  const a = all(), r = a.find((x) => String(x.id) === String(id));
  if (!r || r.status !== 'closed' || !(+exit > 0)) return false;
  const d = r.dir === 'short' ? -1 : 1;
  const risk = Math.abs(r.price - r.stop) || 1;
  Object.assign(r, { exit: +exit, exitNote: note != null ? note : r.exitNote, exitFixedTs: new Date().toISOString(), pnlR: (d * (+exit - r.price)) / risk, pnlPct: d * (+exit / r.price - 1) * 100 });
  save(a);
  return true;
}

export function toCSV() {
  const h = ['ts', 'market', 'symbol', 'dir', 'price', 'stop', 'tp', 'qty', 'consensus', 'macd', 'ema', 'rsi', 'status', 'exit', 'pnlR', 'pnlPct'];
  const cell = (r, k) => (k in r ? r[k] : r.lights && k in r.lights ? r.lights[k] : '');
  return [h.join(';')].concat(all().map((r) => h.map((k) => cell(r, k)).join(';'))).join('\n');
}

// Результат сделки в деньгах относительно внесённых сумм.
// Комиссия берётся из плана записи (feesAtStop = объём × (вход + стоп) × ставка), иначе 0,1%.
// Funding и плата за заём не учитываются, налог не вычитается.
export const currencyOf = (r) => (r.market === 'crypto' ? 'USDT' : '₽');

export function feeRateOf(r) {
  const p = r.plan;
  if (p && r.qty > 0 && p.feesAtStop > 0) {
    const f = p.feesAtStop / (r.qty * (r.price + r.stop));
    if (Number.isFinite(f) && f > 0 && f < 0.05) return f;
  }
  return 0.001;
}

export function resultOf(r, exitPrice = r.exit, endTs = r.exitTs ? Date.parse(r.exitTs) : Date.now()) {
  const x = +exitPrice;
  if (!Number.isFinite(x) || !(+r.qty > 0) || !(+r.price > 0)) return null;
  const p = tradePnl({ ...r, lev: r.lev || 1 }, x, endTs, { feeRate: feeRateOf(r) });
  const eq = +r.equity > 0 ? +r.equity : null;
  return { net: p.net, gross: p.gross, fees: p.fees, margin: p.margin, equity: eq, pctEquity: eq ? (p.net / eq) * 100 : null, pctInvested: p.margin > 0 ? (p.net / p.margin) * 100 : null, cur: currencyOf(r) };
}

const nf = (x, d = 2) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x);
export const sgn = (x, d = 2) => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d);

const lockMark = (r) => { const s = checkSeal(r); return s === 'ok' ? ' <span title="Параметры сделки зафиксированы и не менялись">🔒</span>' : s === 'broken' ? ' <span class="bad" title="Параметры сделки изменены после записи">⚠ изменено</span>' : ''; };

export function render(el) {
  const rows = all();
  el.innerHTML = '<tr><th>Дата</th><th>Актив</th><th>Напр.</th><th>Вход</th><th>Стоп</th><th>Тейк</th><th>Светофор</th><th>Статус</th><th>Итог, R</th><th>Результат</th><th>% капитала</th><th></th></tr>' +
    rows.map((r) => {
      const res = r.status === 'closed' ? resultOf(r) : null;
      const cls = res ? (res.net > 0 ? 'good' : res.net < 0 ? 'bad' : '') : '';
      const word = res ? (res.net > 0 ? 'прибыль ' : res.net < 0 ? 'убыток ' : 'ноль ') : '';
      const resCell = res ? `<span class="${cls}" title="${esc(r.exitNote || '')}">${esc(word + sgn(res.net) + ' ' + res.cur)}</span>` : '';
      const pctCell = res && res.pctEquity != null ? `<span class="${cls}">${esc(sgn(res.pctEquity) + ' %')}</span>` : '';
      const act = r.status === 'open' ? `<button class="mini" data-close="${esc(r.id)}">Закрыть</button>` : `<button class="mini" data-fixexit="${esc(r.id)}">Править выход</button>`;
      return `<tr><td>${esc(String(r.ts).slice(0, 16).replace('T', ' '))}</td><td>${esc(r.symbol)}${lockMark(r)}</td><td>${esc(r.dir)}</td><td>${esc(r.price)}</td><td>${esc((+r.stop).toPrecision(6))}</td><td>${esc((+r.tp).toPrecision(6))}</td><td>${r.lights ? [r.lights.macd, r.lights.ema, r.lights.rsi].map((x) => `<i class="dot ${esc(x)}"></i>`).join('') : ''}</td><td>${esc(r.status)}</td><td>${r.pnlR != null ? esc((+r.pnlR).toFixed(2)) : ''}</td><td>${resCell}</td><td>${pctCell}</td><td>${act}</td></tr>`;
    }).join('');
}
