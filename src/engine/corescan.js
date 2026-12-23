// Сканер «Общий анализ» на ядре анализа: те же таймфреймы, EMA, правила допуска и оценка 0–100, что у автоторговли и Telegram (analyzer.js, entrygate.js, score100.js).
// Для каждого актива и горизонта: загрузка свечей по ролям таймфреймов горизонта, пересчёт ядра, проверка входа. Актив с направленным вердиктом попадает либо в results (вход допущен, есть оценка),
// либо в rejected (сигнал есть, но вход не допущен: причина записана). Нет сигнала: актив нигде не показывается. Загрузка свечей и источники передаются снаружи.
import { analyzeHorizon } from './analyzer.js';
import { horizonSpec } from './horizons.js';
import { entryGate } from './entrygate.js';
import { buildResult, buildRejected, isDirectional } from './corebuild.js';

const fin = Number.isFinite;
// Последний просмотр по горизонтам: недопущенные активы с причинами. Их читают уровни WATCH и POTENTIAL в Telegram (tiersrun.js): наблюдать можно и то, что пока не допущено к входу.
export const lastRejected = {};
// Сканер не применяет настройки автоторговли (направления, «только сильные», порог силы): список показывает всё, что допускают правила анализа.
export const SCAN_GATE = { allowLong: true, allowShort: true, strongOnly: false, minStrength: 0 };

export async function runCoreScan(assets, hz, { load, concurrency = 6, onProgress = () => {}, isCancelled = () => false, analyze = analyzeHorizon, gateFn = entryGate, now = Date.now() } = {}) {
  const results = [], rejected = [], stats = { total: assets.length, done: 0, noData: 0, passed: 0, rejected: 0, current: '' };
  let i = 0;
  const worker = async () => {
    while (i < assets.length && !isCancelled()) {
      const a = assets[i++];
      stats.current = a.name || a.id;
      try {
        const spec = horizonSpec(a.market, hz);
        if (spec.unsupported) stats.noData++;
        else {
          const byTf = {};
          await Promise.all(spec.tfs.map(async (tf) => { try { const c = await load(a, tf); if (Array.isArray(c) && c.length) byTf[tf] = c; } catch { /* таймфрейм недоступен: ядро отметит ограничение данных */ } }));
          if (!Object.keys(byTf).length) stats.noData++;
          else {
            const an = analyze({ market: a.market, id: a.id, byTf, hz, now, fee: a.fee ?? 0.001 });
            if (isDirectional(an) && an.spec) {
              const r = an.spec.roles, derived = spec.derived && spec.derived[r.primary];
              const mainTf = byTf[r.primary] ? r.primary : derived && byTf[derived] ? derived : r.primary, main = byTf[mainTf] || [];
              const pc = byTf[r.entry] && byTf[r.entry].length ? byTf[r.entry] : main, last = pc.length ? pc[pc.length - 1].c : NaN;
              const price = fin(last) && last > 0 ? last : +a.price;
              const g = gateFn(an, price, { ...SCAN_GATE, now });
              if (g.ok) { results.push(buildResult(a, an, g, { hz, price, main, mainTf, byTf })); stats.passed++; }
              else { rejected.push(buildRejected(a, an, g, hz)); stats.rejected++; }
            }
          }
        }
      } catch { stats.noData++; }
      stats.done++;
      onProgress({ ...stats });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  results.sort((x, y) => y.score100 - x.score100);
  rejected.sort((x, y) => (y.strength || 0) - (x.strength || 0));
  if (!isCancelled()) lastRejected[hz] = { at: now, list: rejected.map((r) => ({ ...r })) };
  return { results, rejected, stats: { ...stats, cancelled: isCancelled() } };
}
