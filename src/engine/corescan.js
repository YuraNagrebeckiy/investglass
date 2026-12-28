// Сканер «Общий анализ» на ядре анализа: те же таймфреймы, EMA, правила допуска и оценка 0–100, что у автоторговли и Telegram (analyzer.js, entrygate.js, score100.js).
// Для каждого актива и горизонта: загрузка свечей по ролям таймфреймов горизонта, пересчёт ядра, проверка входа. Актив с направленным вердиктом попадает либо в results (вход допущен, есть оценка),
// либо в rejected (сигнал есть, но вход не допущен: причина записана). Нет сигнала: актив нигде не показывается. Загрузка свечей и источники передаются снаружи.
// Воронка (scanfunnel.js) только наблюдает: у каждого просмотренного актива остаётся запись о судьбе (funnel), состав results и rejected от неё не зависит.
import { analyzeHorizon } from './analyzer.js';
import { horizonSpec } from './horizons.js';
import { entryGate } from './entrygate.js';
import { buildResult, buildRejected, isDirectional } from './corebuild.js';
import { classifyAnalysis, makeEntry, keyOf } from './scanfunnel.js';

const fin = Number.isFinite;
// Последний просмотр по горизонтам: недопущенные активы с причинами. Их читают уровни WATCH и POTENTIAL в Telegram (tiersrun.js): наблюдать можно и то, что пока не допущено к входу.
export const lastRejected = {};
// Последняя воронка по горизонтам: { at, cancelled, keys, list }. keys это все активы, поданные на просмотр, list это записи судеб.
export const lastFunnel = {};
// Сканер не применяет настройки автоторговли (направления, «только сильные», порог силы): список показывает всё, что допускают правила анализа.
export const SCAN_GATE = { allowLong: true, allowShort: true, strongOnly: false, minStrength: 0 };

export async function runCoreScan(assets, hz, { load, concurrency = 6, onProgress = () => {}, isCancelled = () => false, analyze = analyzeHorizon, gateFn = entryGate, now = Date.now() } = {}) {
  const results = [], rejected = [], funnel = [], stats = { total: assets.length, done: 0, noData: 0, passed: 0, rejected: 0, current: '' };
  let i = 0;
  const worker = async () => {
    while (i < assets.length && !isCancelled()) {
      const a = assets[i++];
      stats.current = a.name || a.id;
      let logged = false;
      const put = (fate, reason, text, extra) => { if (logged) return; logged = true; funnel.push(makeEntry(a, hz, fate, reason, text, extra)); };
      try {
        const spec = horizonSpec(a.market, hz);
        if (spec.unsupported) { stats.noData++; put('unsupported', 'bond', spec.reason); }
        else {
          const byTf = {}, missing = [];
          await Promise.all(spec.tfs.map(async (tf) => { try { const c = await load(a, tf); if (Array.isArray(c) && c.length) byTf[tf] = c; else missing.push(tf); } catch { missing.push(tf); /* таймфрейм недоступен: ядро отметит ограничение данных */ } }));
          if (!Object.keys(byTf).length) { stats.noData++; put('no_data', 'no_candles', 'не загрузились таймфреймы: ' + spec.tfs.join(', '), { missing: spec.tfs.slice() }); }
          else {
            const an = analyze({ market: a.market, id: a.id, byTf, hz, now, fee: a.fee ?? 0.001 });
            if (isDirectional(an) && an.spec) {
              const r = an.spec.roles, derived = spec.derived && spec.derived[r.primary];
              const mainTf = byTf[r.primary] ? r.primary : derived && byTf[derived] ? derived : r.primary, main = byTf[mainTf] || [];
              const pc = byTf[r.entry] && byTf[r.entry].length ? byTf[r.entry] : main, last = pc.length ? pc[pc.length - 1].c : NaN;
              const price = fin(last) && last > 0 ? last : +a.price;
              const g = gateFn(an, price, { ...SCAN_GATE, now });
              if (g.ok) { results.push(buildResult(a, an, g, { hz, price, main, mainTf, byTf })); stats.passed++; put('passed', null, '', { dir: an.dir, score: g.score ?? null }); }
              else { rejected.push(buildRejected(a, an, g, hz)); stats.rejected++; put('rejected', g.reason || 'no_data', g.text || '', { dir: an.dir }); }
            } else {
              const c = classifyAnalysis(an);
              put(c.fate, c.reason, c.text, { codes: c.codes, missing });
            }
          }
        }
      } catch (e) { stats.noData++; put('no_data', 'error', String(e && e.message || e).slice(0, 120)); }
      stats.done++;
      onProgress({ ...stats });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  for (let k = i; k < assets.length; k++) funnel.push(makeEntry(assets[k], hz, 'cancelled', 'stopped', ''));
  results.sort((x, y) => y.score100 - x.score100);
  rejected.sort((x, y) => (y.strength || 0) - (x.strength || 0));
  if (!isCancelled()) lastRejected[hz] = { at: now, list: rejected.map((r) => ({ ...r })) };
  lastFunnel[hz] = { at: now, cancelled: isCancelled(), keys: assets.map(keyOf), list: funnel.map((e) => ({ ...e })) };
  return { results, rejected, funnel, stats: { ...stats, cancelled: isCancelled() } };
}
