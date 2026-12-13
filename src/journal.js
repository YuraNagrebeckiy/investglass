import { esc } from './util/esc.js';
import { tradePnl } from './engine/trade.js';
import { sealOf, checkSeal } from './engine/lock.js';
import { applyMove, movesSummary, violationCount } from './engine/moves.js';
import { outcomeOf, rowOf, toCsv, exportJson } from './engine/report.js';
import { loadOverrides } from './engine/profile.js';

const K = 'ig_journal';
export const all = () => { try { return JSON.parse(localStorage.getItem(K)) || []; } catch { return []; } };
const save = (a) => localStorage.setItem(K, JSON.stringify(a));

export function add(e) {
  const a = all();
  const rec = { id: Date.now(), ts: new Date().toISOString(), status: 'open', ...e };
  if (rec.locked) rec.seal = sealOf(rec);
  a.unshift(rec); save(a); return rec;
}

// Риск в R считается от начального стопа: если стоп двигали, начальный лежит в stop0.
const risk0 = (r) => Math.abs(r.price - (r.stop0 != null ? r.stop0 : r.stop)) || 1;

// extra: { mfe, mae, at } из автозакрытия (лучший и худший ход цены, время срабатывания в мс); в итог сделки (outcome) попадают вместе с видом закрытия и длительностью.
export function close(id, exit, note, snapshot, extra = {}) {
  const a = all(), r = a.find((x) => x.id === id);
  if (!r) return;
  const d = r.dir === 'short' ? -1 : 1;
  const risk = risk0(r);
  const outcome = outcomeOf(r, exit, extra && Number.isFinite(extra.at) ? extra.at : Date.now(), note, extra || {});
  Object.assign(r, { outcome, status: 'closed', exit, exitTs: new Date().toISOString(), exitNote: note, exitSnapshot: snapshot, pnlR: (d * (exit - r.price)) / risk, pnlPct: d * (exit / r.price - 1) * 100 });
  save(a);
}

// Исправление цены выхода у уже закрытой сделки: время закрытия остаётся, добавляется отметка об исправлении.
export function fixExit(id, exit, note) {
  const a = all(), r = a.find((x) => String(x.id) === String(id));
  if (!r || r.status !== 'closed' || !(+exit > 0)) return false;
  const d = r.dir === 'short' ? -1 : 1;
  const risk = risk0(r);
  Object.assign(r, { exit: +exit, exitNote: note != null ? note : r.exitNote, exitFixedTs: new Date().toISOString(), pnlR: (d * (+exit - r.price)) / risk, pnlPct: d * (+exit / r.price - 1) * 100 });
  if (r.outcome) r.outcome = { ...r.outcome, pnlR: r.pnlR, pnlPct: r.pnlPct };
  save(a);
  return true;
}

// Ручное движение стопа или тейка у открытой записи: проверка, история с причиной, пересчёт текущего риска (plan.lossNet).
export function moveLevel(id, kind, price, opt = {}) {
  const a = all(), r = a.find((x) => String(x.id) === String(id));
  if (!r || r.status !== 'open') return { ok: false, error: 'Запись не найдена или уже закрыта.' };
  const res = applyMove(r, kind, price, opt);
  if (res.ok) save(a);
  return res;
}

// Таблица для Excel: первые 16 колонок прежние, дальше класс, горизонт, параметры, стоп и тейк в ATR, отпечаток настроек, вид закрытия, длительность, ход цены и результат в деньгах.
export function toCSV() { return toCsv(all().map((r) => rowOf(r, resultOf))); }

// Все записи вместе со снимками настроек и итогами и сохранённые настройки анализа: для подбора параметров.
export const exportJSON = () => exportJson(all(), loadOverrides(localStorage));

// Результат сделки в деньгах относительно внесённых сумм.
// Комиссия берётся из плана записи (feesAtStop = объём × (вход + стоп) × ставка), иначе 0,1%.
// Funding и плата за заём не учитываются, налог не вычитается.
export const currencyOf = (r) => (r.market === 'crypto' ? 'USDT' : '₽');

export function feeRateOf(r) {
  const p = r.plan;
  if (p && r.qty > 0 && p.feesAtStop > 0) {
    const f = p.feesAtStop / (r.qty * (r.price + (r.stop0 != null ? r.stop0 : r.stop)));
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

const lockMark = (r) => { const s = checkSeal(r); return s === 'ok' ? ' <span title=\"Параметры сделки зафиксированы и не менялись\">🔒</span>' : s === 'broken' ? ' <span class=\"bad\" title=\"Параметры сделки изменены после записи\">⚠ изменено</span>' : ''; };

// Пометка у стопа или тейка, который двигали вручную: число движений и подсказка с историей; для стопа против позиции знак нарушения.
const moveMark = (r, kind) => {
  const n = (r.moves || []).filter((m) => m.kind === kind).length;
  if (!n) return '';
  const bad = kind === 'stop' && (r.moves || []).some((m) => m.kind === 'stop' && m.violation);
  return ` <span class=\"${bad ? 'bad' : ''}\" title=\"${esc((bad ? 'Есть нарушение плана. ' : '') + 'Начальный уровень ' + (kind === 'stop' ? r.stop0 : r.tp0) + '. ' + movesSummary(r, kind))}\">${bad ? '⚠' : '↕'}${n}</span>`;
};

export function render(el) {
  const rows = all();
  el.innerHTML = '<tr><th>Дата</th><th>Актив</th><th>Напр.</th><th>Вход</th><th>Стоп</th><th>Тейк</th><th>Светофор</th><th>Статус</th><th>Итог, R</th><th>Результат</th><th>% капитала</th><th></th></tr>' +
    rows.map((r) => {
      const res = r.status === 'closed' ? resultOf(r) : null;
      const cls = res ? (res.net > 0 ? 'good' : res.net < 0 ? 'bad' : '') : '';
      const word = res ? (res.net > 0 ? 'прибыль ' : res.net < 0 ? 'убыток ' : 'ноль ') : '';
      const resCell = res ? `<span class=\"${cls}\" title=\"${esc(r.exitNote || '')}\">${esc(word + sgn(res.net) + ' ' + res.cur)}</span>` : '';
      const pctCell = res && res.pctEquity != null ? `<span class=\"${cls}\">${esc(sgn(res.pctEquity) + ' %')}</span>` : '';
      const act = r.status === 'open' ? `<button class=\"mini\" data-close=\"${esc(r.id)}\">Закрыть</button> <button class=\"mini\" data-move=\"${esc(r.id)}\" title=\"Двигать стоп и тейк, смотреть историю движений\">Стоп/тейк</button>` : `<button class=\"mini\" data-fixexit=\"${esc(r.id)}\">Править выход</button>`;
      return `<tr><td>${esc(String(r.ts).slice(0, 16).replace('T', ' '))}</td><td>${esc(r.symbol)}${lockMark(r)}</td><td>${esc(r.dir)}</td><td>${esc(r.price)}</td><td>${esc((+r.stop).toPrecision(6))}${moveMark(r, 'stop')}</td><td>${esc((+r.tp).toPrecision(6))}${moveMark(r, 'tp')}</td><td>${r.lights ? [r.lights.macd, r.lights.ema, r.lights.rsi].map((x) => `<i class=\"dot ${esc(x)}\"></i>`).join('') : ''}</td><td>${esc(r.status)}</td><td>${r.pnlR != null ? esc((+r.pnlR).toFixed(2)) : ''}</td><td>${resCell}</td><td>${pctCell}</td><td>${act}</td></tr>`;
    }).join('');
}
