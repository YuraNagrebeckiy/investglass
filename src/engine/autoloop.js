// Цикл автоторговли: один проход по счетам и кандидатам. Всё внешнее (хранилища, анализ, цены, свечи) передаётся снаружи, поэтому логика проверяется тестами без браузера.
// За проход: (1) открытые позиции прокручиваются по свечам и закрываются по стопу или тейку, (2) каждый кандидат пересчитывается ядром, проходит правила
// «идеального входа» (entrygate.js, включая оценку 0–100 из score100.js) и лимиты суммы (autotrade.js), после чего позиция открывается виртуально. Деньги не настоящие.
// Если свечи основного загрузчика не доходят до момента входа (долгое отсутствие), они дополняются более ранними (deephistory.js, в браузере для крипты).
// Актив, по которому уже есть открытая позиция (на любом горизонте и в любую сторону), не пересчитывается и не открывается повторно, пока позиция не закрыта по стопу, тейку или вручную: смены направления «вход-выход» нет. В проходе он помечается «уже в сделке».
import { entryGate, buildDecision } from './entrygate.js';
import { openWithLimits } from './autotrade.js';
import { settle, marginOf } from './simulator.js';
import { deepenTrack } from './deephistory.js';

const SILENT = new Set(['no_signal', 'duplicate', 'already_open']);
const REPEAT_MS = 24 * 3600e3;
const symOf = (p) => p.symbol || String(p.id || '').split(':')[1] || '';

// ctx: { now, accounts: { crypto: { store, enabled, cfg, reserve?, cancel?, sync? }, moex: {...} }, candidates: [{ market, id, name, hz }], analyze(c), priceOf(c, analysis), loadTrack(position, cls), classOf(market), lotOf(candidate), memo, maxCandidates, maxNew }
// cfg: { lev (плечо, только крипта), riskPct, reservePct (запас денег в процентах от выделенной суммы, не идёт в сделки), minNotional, maxNotional, maxOpen, maxSameDir (лимит одинаковых позиций, 0: без лимита), feeRate, allowLong, allowShort, strongOnly, minStrength, maxChaseAtr, maxAgeMs, sizing }
// cfg.sizing = 'slots': сумма сделки считается как доля свободных денег (за вычетом запаса) на число свободных мест, объём кратен лоту (ctx.lotOf), вход по минимуму не пропускается.
export async function runCycle(ctx) {
  const now = Number.isFinite(ctx.now) ? ctx.now : Date.now(), memo = ctx.memo || new Map(), out = { checked: 0, opened: [], skipped: [], events: [], errors: [], noFunds: [] };
  const classOf = ctx.classOf || ((m) => (m === 'crypto' ? 'crypto' : 'moex'));
  const progress = (text) => { try { if (ctx.onProgress) ctx.onProgress({ text, checked: out.checked, total: (ctx.candidates || []).length }); } catch { /* прогресс не должен останавливать торговый цикл */ } };
  progress('Проверяю открытые виртуальные позиции и стопы/тейки…');
  for (const [cls, a] of Object.entries(ctx.accounts || {})) {
    if (!a || !a.store) continue;
    try {
      if (!(await a.store.getAccount())) continue;
      const t = await a.store.tick(async (p) => deepenTrack(p, await ctx.loadTrack(p, cls), ctx.olderCandles || null), { now });
      for (const e of t.events) if (e.type !== 'no_data') out.events.push({ cls, ...e });
      if (a.sync) await a.sync();
    } catch (e) { out.errors.push(`${cls}: ${e.message}`); }
  }
  const maxNew = ctx.maxNew > 0 ? ctx.maxNew : 5;
  // Память страницы сбрасывается при перезапуске, поэтому последняя причина по каждому активу берётся ещё и из журнала решений хранилища: та же причина не пишется повторно в течение суток.
  const recent = new Map();
  const lastOf = async (a) => {
    let m = recent.get(a.store);
    if (!m) {
      m = new Map();
      try { for (const d of [...(await a.store.listDecisions(500))].sort((x, y) => (x.at || 0) - (y.at || 0))) if (d && d.key) m.set(d.key, { kind: d.kind, at: d.at || 0 }); } catch { /* журнал недоступен: пишем как раньше */ }
      recent.set(a.store, m);
    }
    return m;
  };
  const logSkip = async (a, c, reason, text) => {
    out.skipped.push({ market: c.market, id: c.id, hz: c.hz, reason, text });
    if (SILENT.has(reason)) return;
    const k = `${c.market}:${c.id}:${c.hz}`, kind = 'skip:' + reason;
    if (memo.get(k) === reason) return;
    memo.set(k, reason);
    const m = await lastOf(a), prev = m.get(k);
    if (prev && prev.kind === kind && now - prev.at < REPEAT_MS) return;
    await a.store.logDecision({ key: k, kind, at: now, market: c.market, id: c.id, hz: c.hz, text });
    m.set(k, { kind, at: now });
  };
  const candidates = (ctx.candidates || []).slice(0, ctx.maxCandidates > 0 ? ctx.maxCandidates : 60);
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (out.opened.length >= maxNew) { progress(`Лимит новых входов достигнут (${maxNew}); завершаю проход…`); break; }
    progress(`Проверяю ${i + 1} из ${candidates.length}: ${c.name || c.id}, ${c.hz}.`);
    const a = (ctx.accounts || {})[classOf(c.market)];
    if (!a || !a.enabled || !a.store) continue;
    out.checked += 1;
    try {
      const cfg = a.cfg || {};
      const acct = await a.store.getAccount();
      if (!acct) continue;
      const open = (await a.store.listPositions()).filter((p) => p.status !== 'closed');
      const mine = open.find((p) => p.market === c.market && symOf(p) === c.id);
      if (mine) {
        progress(`${c.name || c.id}: уже в сделке (${mine.dir === 'long' ? 'Long' : 'Short'}, вход ${mine.entry}, стоп ${mine.stop}, цель ${mine.tp}), пропускаю до закрытия позиции.`);
        await logSkip(a, c, 'already_open', 'Актив уже в сделке: пока позиция открыта, он не пересчитывается и не открывается повторно');
        continue;
      }
      if (cfg.maxOpen > 0 && open.length >= cfg.maxOpen) { out.skipped.push({ market: c.market, id: c.id, hz: c.hz, reason: 'max_open' }); continue; }
      progress(`Анализирую ${c.name || c.id}: пересчитываю индикаторы и сигнал…`);
      const an = await ctx.analyze(c);
      progress(`Сверяю ${c.name || c.id}: проверяю цену и условия входа…`);
      const price = await ctx.priceOf(c, an);
      const g = entryGate(an, price, { ...cfg, now });
      if (!g.ok) { progress(`${c.name || c.id}: вход отклонён — ${g.text || g.reason}.`); await logSkip(a, c, g.reason, g.text); continue; }
      const { decision, candles } = buildDecision(an, { name: c.name, price, nowSec: Math.floor(now / 1000), fee: cfg.feeRate, gate: g });
      const r = openWithLimits(acct, open, decision, candles, { riskPct: cfg.riskPct, reservePct: cfg.reservePct, allowShort: cfg.allowShort !== false, minNotional: cfg.minNotional, maxNotional: cfg.maxNotional, sizing: cfg.sizing, maxOpen: cfg.maxOpen, maxSameDir: cfg.maxSameDir, lot: ctx.lotOf ? ctx.lotOf(c) : 0, lev: cfg.lev, fundingRate8h: cfg.fundingRate8h });
      if (!r.ok) { await logSkip(a, c, r.reason, r.text); continue; }
      if (a.reserve) {
        const f = await a.reserve(r.position);
        if (!f.ok) { out.noFunds.push({ market: c.market, id: c.id, text: f.text }); await logSkip(a, c, 'no_funds', f.text); continue; }
      }
      try {
        await a.store.commitOpen({ account: r.account, position: r.position, decision: { key: decision.key, market: c.market, id: c.id, hz: c.hz, dir: decision.dir, verdict: an.verdict, strength: an.strength, score: g.score != null ? g.score : null, price } });
      } catch (e) { if (a.cancel) await a.cancel(r.position); throw e; }
      out.opened.push({ key: decision.key, market: c.market, id: c.id, dir: decision.dir, qty: r.position.qty, entry: r.position.entry, score: g.score != null ? g.score : null });
      progress(`${c.name || c.id}: виртуальная позиция открыта (${decision.dir === 'long' ? 'Long' : 'Short'}).`);
      memo.delete(`${c.market}:${c.id}:${c.hz}`);
    } catch (e) { out.errors.push(`${c.market}:${c.id}: ${e.message}`); }
  }
  for (const a of Object.values(ctx.accounts || {})) { try { if (a && a.sync) await a.sync(); } catch (e) { out.errors.push('sync: ' + e.message); } }
  progress(`Проход завершён: проверено ${out.checked}, входов ${out.opened.length}, событий выхода ${out.events.length}, ошибок ${out.errors.length}.`);
  return out;
}

// Выключение с закрытием: все открытые позиции закрываются по текущей цене (с проскальзыванием против сделки), деньги возвращаются на счёт.
export async function closeAll(store, priceOf, now = Date.now()) {
  const res = { closed: [], failed: [] };
  let account = await store.getAccount();
  if (!account) return res;
  for (const p of (await store.listPositions()).filter((x) => x.status !== 'closed')) {
    try {
      const px = await priceOf(p);
      if (!(px > 0)) throw new Error('нет цены');
      const d = p.dir === 'short' ? -1 : 1, slip = (p.assumptions && p.assumptions.slip) || 0, exit = px * (1 - d * slip);
      const gross = d * (exit - p.entry) * p.qty, feeOut = p.qty * exit * p.feeRate, net = Math.max(gross - p.feeIn - feeOut - (p.funding || 0), -marginOf(p) - p.feeIn);
      const pos = { ...p, status: 'closed', exit, exitT: Math.floor(now / 1000), exitReason: 'manual_close', gross, feeOut, net, pnlR: p.riskAmount > 0 ? net / p.riskAmount : null };
      account = settle(account, pos);
      await store.commitClose({ account, position: pos });
      res.closed.push(pos);
    } catch (e) { res.failed.push({ id: p.id, error: e.message }); }
  }
  return res;
}
