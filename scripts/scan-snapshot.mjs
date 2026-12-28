// Контрольный снимок «Общего анализа» на фиксированных данных (без сети): списки допущенных и недопущенных по трём горизонтам.
// Запуск:  node scripts/scan-snapshot.mjs <корень репозитория> <файл.json>      снимок кода из указанной папки
//          node scripts/scan-snapshot.mjs --compare <до.json> <после.json>      сравнение двух снимков (код выхода 1, если есть расхождения)
// Данные синтетические и детерминированные (генератор с фиксированным зерном), время расчёта фиксировано. В снимок входят только поля допуска, поэтому он не зависит от воронки.
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const HZS = ['short', 'mid', 'long'];
const END = 1798401600, NOW = (END + 3600) * 1000;
const STEP = { '5m': 300, '10m': 600, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2678400 };

function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function series(seed, tf, n, drift, vol, p0) {
  const r = rng(seed * 131 + tf.length * 17 + (STEP[tf] % 997)), step = STEP[tf], out = [];
  let p = p0;
  for (let i = 0; i < n; i++) {
    const o = p, c = o * (1 + drift * (i < n * 0.8 ? 1 : -0.6) + vol * (r() - 0.5) * 2), h = Math.max(o, c) * (1 + vol * r() * 0.5), l = Math.min(o, c) * (1 - vol * r() * 0.5);
    out.push({ t: END - (n - 1 - i) * step, o, h, l, c, v: 1000 * (0.5 + r()) });
    p = c;
  }
  return out;
}

export function makeAssets() {
  const assets = [];
  for (let i = 0; i < 60; i++) {
    const market = i < 40 ? 'crypto' : 'stock', kind = i % 6, drift = [0.004, -0.004, 0.0003, 0.002, 0.003, 0][kind], vol = [0.012, 0.012, 0.02, 0.01, 0.015, 0.01][kind];
    const id = market === 'crypto' ? 'C' + i + '-USDT' : 'S' + i, price = 5 + (i * 7) % 90;
    const bars = (tf) => (kind === 4 ? ({ '1d': 120, '1w': 30, '1M': 10 }[tf] || 300) : 300);
    const noMarket = (tf) => (market === 'crypto' ? tf === '10m' : ['5m', '15m', '30m', '4h'].includes(tf));
    assets.push({
      id, name: id, market, fee: 0.001, price,
      load: async (tf) => { if (kind === 5 || noMarket(tf)) throw new Error('нет данных'); return series(i + 1, tf, bars(tf), drift, vol, price); },
    });
  }
  return assets;
}

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] === undefined ? null : o[k]]));
const byId = (a, b) => (a.market + a.id + a.dir < b.market + b.id + b.dir ? -1 : 1);

async function snapshot(root) {
  const { runCoreScan } = await import(pathToFileURL(path.join(path.resolve(root), 'src/engine/corescan.js')).href);
  const assets = makeAssets(), out = { now: NOW, assets: assets.length, hz: {} };
  for (const hz of HZS) {
    const res = await runCoreScan(assets, hz, { load: (a, tf) => a.load(tf), now: NOW, concurrency: 6 });
    out.hz[hz] = {
      passed: res.results.map((r) => pick(r, ['id', 'market', 'dir', 'price', 'stop', 'tp', 'rr', 'score100', 'scoreLabel', 'gateOk', 'verdict', 'strength'])).sort(byId),
      rejected: res.rejected.map((r) => pick(r, ['id', 'market', 'dir', 'reason', 'text', 'strength', 'verdict'])).sort(byId),
      stats: pick(res.stats, ['total', 'done', 'noData', 'passed', 'rejected']),
    };
    if (res.funnel) {
      const c = {};
      for (const e of res.funnel) c[e.fate] = (c[e.fate] || 0) + 1;
      console.log(hz + ': воронка', JSON.stringify(c), 'записей', res.funnel.length, 'из', assets.length);
    }
  }
  return out;
}

function compare(a, b) {
  let bad = 0;
  for (const hz of HZS) {
    for (const part of ['passed', 'rejected']) {
      const A = a.hz[hz][part], B = b.hz[hz][part], ka = new Map(A.map((x) => [x.market + ':' + x.id + ':' + x.dir, JSON.stringify(x)])), kb = new Map(B.map((x) => [x.market + ':' + x.id + ':' + x.dir, JSON.stringify(x)]));
      const only1 = [...ka.keys()].filter((k) => !kb.has(k)), only2 = [...kb.keys()].filter((k) => !ka.has(k)), diff = [...ka.keys()].filter((k) => kb.has(k) && ka.get(k) !== kb.get(k));
      if (only1.length || only2.length || diff.length) { bad++; console.log(`РАСХОЖДЕНИЕ ${hz}/${part}: только до [${only1}] только после [${only2}] отличаются поля [${diff}]`); }
      else console.log(`идентично ${hz}/${part}: ${A.length}`);
    }
    if (JSON.stringify(a.hz[hz].stats) !== JSON.stringify(b.hz[hz].stats)) { bad++; console.log(`РАСХОЖДЕНИЕ ${hz}/stats`, JSON.stringify(a.hz[hz].stats), JSON.stringify(b.hz[hz].stats)); }
    else console.log(`идентично ${hz}/stats: ${JSON.stringify(a.hz[hz].stats)}`);
  }
  console.log(bad ? `ИТОГ: расхождений ${bad}` : 'ИТОГ: снимки полностью совпадают');
  return bad;
}

const [, , x, y, z] = process.argv;
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (x === '--compare') process.exit(compare(JSON.parse(readFileSync(y, 'utf8')), JSON.parse(readFileSync(z, 'utf8'))) ? 1 : 0);
  else if (x && y) { const s = await snapshot(x); writeFileSync(y, JSON.stringify(s, null, 1)); console.log('снимок записан:', y, '| допущено', HZS.map((h) => h + ' ' + s.hz[h].passed.length).join(', '), '| не допущено', HZS.map((h) => h + ' ' + s.hz[h].rejected.length).join(', ')); }
  else console.log('Запуск: node scripts/scan-snapshot.mjs <корень> <файл.json> | --compare <до.json> <после.json>');
}
