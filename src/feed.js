// Единая загрузка данных и запуск аналитического ядра для одного актива: свечи всех нужных таймфреймов, общий кэш свечей, результат трёх горизонтов в общем кэше результатов.
// Окно актива, карточка «Общего анализа» и автоторговля получают результат отсюда, поэтому показатели для одного актива, горизонта и момента расчёта совпадают.
// Свечи в память кладутся с временем загрузки; повторный запрос в пределах ttl берёт их из памяти, а не из сети.
import { analyzeAll } from './engine/analyzer.js';
import { groupOf, horizonSpec } from './engine/horizons.js';
import * as cache from './engine/resultcache.js';

const ISS = 'https://iss.moex.com/iss';
// Какие таймфреймы нужны ядру. 4h Мосбиржи строится из 1h, поэтому отдельно не загружается.
export const TFS = { crypto: ['15m', '1h', '4h', '1d', '1w', '1M'], moex: ['10m', '1h', '1d', '1w', '1M'] };

// Какие свечи нужно загрузить для одного горизонта: производный таймфрейм (4h Мосбиржи) заменяется источником (1h).
export function loadTfs(cls, hz) {
  if (groupOf(cls) === 'bond') return [];
  const spec = horizonSpec(cls, hz);
  return [...new Set(spec.tfs.map((tf) => spec.derived[tf] || tf))];
}

export function classFrom(market, kind) {
  const m = String(market || '').toLowerCase();
  if (m === 'crypto') return 'crypto';
  if (m === 'stocks' || m === 'stock') return kind === 'funds' ? 'fund' : kind === 'metals' ? 'metal' : 'stock';
  return ['fund', 'metal', 'fx', 'bond'].includes(m) ? m : 'stock';
}

// Постраничная загрузка: ISS отдаёт не больше 500 строк за запрос. getPage(смещение) возвращает свечи страницы. Повторы по времени отбрасываются.
export async function paged(getPage, { pageSize = 500, maxPages = 8 } = {}) {
  const out = [], seen = new Set();
  for (let i = 0; i < maxPages; i++) {
    const rows = await getPage(out.length);
    if (!rows || !rows.length) break;
    const fresh = rows.filter((r) => !seen.has(r.t));
    fresh.forEach((r) => seen.add(r.t)); out.push(...fresh);
    if (rows.length < pageSize || !fresh.length) break;
  }
  return out.sort((a, b) => a.t - b.t);
}

const msk = (s) => Math.floor(Date.parse(String(s).replace(' ', 'T') + '+03:00') / 1000);
// Часовые свечи Мосбиржи за 130 дней: для EMA 200 на 4h-блоках нужно около 200 блоков, а один запрос ISS даёт максимум 500 часовых строк.
async function deepHourly(cls, id, getJson) {
  const base = cls === 'metal' ? 'currency/markets/selt/boards/CETS' : 'stock/markets/shares/boards/TQBR';
  const from = new Date(Date.now() - 130 * 864e5).toISOString().slice(0, 10);
  return paged(async (start) => {
    if (start) await new Promise((r) => setTimeout(r, 120));
    const js = await getJson(`${ISS}/engines/${base}/securities/${encodeURIComponent(id)}/candles.json?iss.meta=off&interval=60&from=${from}&start=${start}`, { validate: (j) => j && typeof j === 'object' });
    const t = js.candles; if (!t) return [];
    return t.data.map((r) => { const o = Object.fromEntries(t.columns.map((c, i) => [c, r[i]])); return { t: msk(o.begin), o: o.open, h: o.high, l: o.low, c: o.close, v: o.volume }; });
  });
}

let feesP = null;
const getFees = () => (feesP ||= fetch('config/fees.json').then((r) => r.json()).catch(() => null));
async function defaultFee(cls) {
  const f = await getFees();
  try {
    if (cls === 'crypto') return f.crypto.okx.spot.taker;
    if (cls === 'fx') return 0.0005;
    return f.brokers[0].brokerRate + f.brokers[0].exchangeStock;
  } catch { return cls === 'fx' ? 0.0005 : 0.001; }
}

// Загрузчики по умолчанию подключаются лениво, чтобы модуль можно было проверять без сети.
async function defaultLoad(cls, id, tf) {
  if (cls === 'crypto') { const okx = await import('./data/okx.js'); return { candles: await okx.candles(id, tf, 300) }; }
  const moex = await import('./data/moex.js');
  if (cls === 'fx') { const r = await moex.fx(id.slice(0, 3), tf); return { candles: r.candles, closeOnly: /только закрытие/.test(r.source || '') }; }
  if (tf === '1h') { try { const { getJson } = await import('./data/net.js'); const c = await deepHourly(cls, id, getJson); if (c.length) return { candles: c }; } catch { /* ниже обычная загрузка */ } }
  return { candles: await moex.candles(id, tf) };
}
async function defaultFlags() {
  const out = {};
  try { const okx = await import('./data/okx.js'); out.okxCopy = !!okx.state.sheet; out.binance = !!okx.state.binance; out.alt = okx.state.alt || ''; } catch { /* нет модуля */ }
  try { const moex = await import('./data/moex.js'); out.moexCopy = !!(moex.usedSnapshot && moex.usedSnapshot.sheet); } catch { /* нет модуля */ }
  return out;
}

export function createFeed({ load = defaultLoad, now = () => Date.now(), ttl = 90000, fee = defaultFee, flags = defaultFlags } = {}) {
  const mem = new Map();
  const candles = (cls, id, tf, { fresh = false } = {}) => {
    const k = `${cls}:${id}:${tf}`, hit = mem.get(k);
    if (!fresh && hit && now() - hit.at < ttl) return hit.p;
    if (mem.size > 1500) for (const [key, v] of mem) if (now() - v.at >= ttl) mem.delete(key);
    const p = Promise.resolve().then(() => load(cls, id, tf));
    mem.set(k, { at: now(), p });
    p.catch(() => { if (mem.get(k) && mem.get(k).p === p) mem.delete(k); });
    return p;
  };
  async function analyze({ market, kind, id, name }) {
    const cls = classFrom(market, kind), group = groupOf(cls), errors = {}, byTf = {}, meta = {}, loaded = {};
    if (group !== 'bond') {
      const got = await Promise.allSettled(TFS[group].map((tf) => candles(cls, id, tf)));
      got.forEach((r, i) => {
        const tf = TFS[group][i];
        if (r.status === 'fulfilled' && r.value && Array.isArray(r.value.candles) && r.value.candles.length) { byTf[tf] = r.value.candles; loaded[tf] = r.value.candles.length; if (r.value.closeOnly) meta[tf] = { closeOnly: true }; }
        else errors[tf] = r.status === 'rejected' ? String((r.reason && r.reason.message) || r.reason) : 'пустой ответ';
      });
    }
    const t = now(), results = analyzeAll({ market: cls, id, byTf, meta, now: t, fee: await fee(cls) });
    for (const hz of ['short', 'mid', 'long']) cache.put(results[hz]);
    return { cls, id, name: name || id, at: t, results, conflicts: results.conflicts, loaded, errors, flags: await flags() };
  }
  return { candles, analyze, feeFor: (cls) => fee(cls), clear: () => mem.clear() };
}

export const feed = createFeed();
