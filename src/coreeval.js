// Перевод результата аналитического ядра в форму, которую ждут список и окно актива (светофор: indicators, overall, consensus, atr, price, detail).
// Цвета и числа берутся из ядра без пересчёта, поэтому список, светофор и блок «Три горизонта» показывают одно и то же.
import { analyzeHorizon } from './engine/analyzer.js';
import * as cache from './engine/resultcache.js';

const anyRed = (L) => !!L && [L.ema, L.macd, L.rsi].includes('red');
const unusable = (r) => !r || !r.spec || !r.quality || r.quality.status === 'insufficient' || r.quality.status === 'unsupported';

// dir: 'long' | 'short'. Возвращает null, если данных недостаточно: такой актив без оценки, а не «ждать».
export function toEval(r, dir) {
  if (unusable(r)) return null;
  const P = r.tfs[r.spec.roles.primary], C = r.tfs[r.spec.roles.confirm];
  if (!P || !C) return null;
  const L = P.lights[dir], want = dir === 'short' ? 'SHORT' : 'LONG';
  const match = r.verdict === want || r.verdict === 'STRONG_' + want;
  const overall = match ? 'green' : anyRed(L) || anyRed(C.lights[dir]) ? 'red' : 'yellow';
  const detail = {};
  for (const tf of Object.keys(r.quality.tfs)) {
    const t = r.tfs[tf]; if (!t) continue;
    const l = t.lights[dir];
    detail[tf] = { macd: l.macd ?? 'none', ema: l.ema ?? 'none', rsi: l.rsi ?? 'none', rsiValue: t.values.rsi, atr: t.values.atr };
  }
  const score = r.scores[dir];
  return {
    indicators: { macd: L.macd, ema: L.ema, rsi: L.rsi }, overall, consensus: score, atr: P.values.atr, price: P.values.price, detail,
    verdict: match ? r.verdict : r.verdict === 'NO_TRADE' ? 'NO_TRADE' : 'WAIT', strength: Math.round(((score + 1) / 2) * 100),
    quality: r.quality.status, qualityReasons: r.quality.reasons, reasons: dir === r.dir ? r.reasons : [], plan: dir === r.dir ? r.plan : null, core: r.core, primaryTf: r.spec.roles.primary,
  };
}

// Один актив для списка: результат ядра кладётся в общий кэш, под тот же ключ, что берёт окно актива.
export function analyzeRow({ cls, id, byTf, meta = {}, hz, now = Date.now(), fee }) {
  const core = analyzeHorizon({ market: cls, id, byTf, meta, hz, now, fee });
  cache.put(core);
  const long = toEval(core, 'long'), short = toEval(core, 'short');
  if (!long || !short) return { res: null, core };
  return { res: { long, short, rsi: long.detail[long.primaryTf].rsiValue, atrPct: (long.atr / long.price) * 100 }, core };
}
