// Результат сканера «Общий анализ» на основе ядра (analyzer.js): адаптер к прежней форме записи, которую читают карточка актива, автоторговля и Telegram.
// Чистые функции без сети. Оценка 0–100 берётся из score100.js через entryGate: допущенный актив (gateOk) получает оценку, недопущенный попадает в список причин.
import { scoreLabel } from './score100.js';

const fin = Number.isFinite;
export const isDirectional = (an) => !!an && /^(STRONG_)?(LONG|SHORT)$/.test(an.verdict || '');

// a: { id, name, market, fee }. an: результат analyzeHorizon. gate: результат entryGate. ctx: { hz, price, main, mainTf, byTf }.
export function buildResult(a, an, gate, ctx) {
  const dir = an.dir, r = an.spec.roles, T = an.tfs || {}, P = T[r.primary], pv = (P && P.values) || {}, pl = an.plan, x = an.ext || {};
  const L = (tf) => (T[tf] && T[tf].lights && T[tf].lights[dir]) || null;
  const detail = {};
  for (const tf of [r.primary, r.confirm, r.entry]) { const l = L(tf); if (l) detail[tf] = { ...l, rsiValue: T[tf].values && fin(T[tf].values.rsi) ? T[tf].values.rsi : null }; }
  const ok = !!(gate && gate.ok), s100 = ok && fin(gate.score) ? gate.score : null;
  return {
    id: a.id, name: a.name, market: a.market, dir, needMargin: dir === 'short' && (a.market === 'stock' || a.market === 'fund' || a.market === 'metal'),
    price: ctx.price, atr: pl.atr, atrPct: ctx.price > 0 ? (pl.atr / ctx.price) * 100 : null,
    consensus: s100 != null ? s100 / 100 : 0, lights: L(r.primary) || {}, detail, tfs: Object.keys(detail), volRatio: fin(pv.volRatio) ? pv.volRatio : null,
    stop: pl.stop, tp: pl.tp, rr: pl.rrNet, fee: a.fee ?? 0.001, mainTf: ctx.mainTf, main: ctx.main, byTf: ctx.byTf, horizon: ctx.hz,
    structure: x.struct || null, cfg: { stopK: pl.stopK, tpK: pl.tpK, minRR: pl.minRR, minTfs: 2 },
    score: s100 != null ? s100 : 0, verdict: an.verdict, strength: an.strength, core: an.core,
    score100: s100, scoreLabel: s100 != null ? scoreLabel(s100) : null, scoreParts: ok ? gate.scoreParts || null : null, scorePenalties: ok ? gate.scorePenalties || [] : [],
    gateOk: ok, gateReason: ok ? null : (gate && gate.reason) || 'no_data', gateText: ok ? '' : (gate && gate.text) || '',
  };
}

// Сигнал ядра есть, но вход не допущен: что именно мешает.
export function buildRejected(a, an, gate, hz) {
  return { id: a.id, name: a.name, market: a.market, dir: an.dir, horizon: hz, verdict: an.verdict, strength: an.strength, reason: (gate && gate.reason) || 'no_data', text: (gate && gate.text) || '' };
}
