// Отчёты по журналу: снимок настроек при входе, итог сделки, плоская таблица для CSV и сводка по наборам настроек.
// Модуль чистый: данные приходят снаружи, поэтому его можно проверять без браузера.

// Короткий устойчивый отпечаток набора настроек: одинаковые настройки дают одинаковый код, и сделки можно сравнивать между собой.
export function hashOf(obj) {
  const s = JSON.stringify(obj); let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const pickProfile = (p) => ({ ind: p.ind, cfg: { tfs: p.cfg.tfs, stopK: p.cfg.stopK, tpK: p.cfg.tpK, minRR: p.cfg.minRR, minTfs: p.cfg.minTfs, struct: p.cfg.struct } });

// Что именно считалось при отборе актива: класс, горизонт, все параметры индикаторов, таймфреймы, стоп, тейк и порог, итог правила структуры.
// result: запись сканера (judge), profile: профиль, действующий сейчас (profileFor), isCustom: отличается ли он от стандарта.
export function setupFromResult(result, profile, isCustom) {
  const r = result || {}, s = r.structure || null;
  return {
    v: 1, cls: r.market || (profile && profile.cls) || null, horizon: r.horizon || (profile && profile.hz) || null, dir: r.dir || null,
    custom: !!isCustom, hash: profile ? hashOf(pickProfile(profile)) : null, profile: profile ? pickProfile(profile) : null,
    scan: r.cfg ? { stopK: r.cfg.stopK, tpK: r.cfg.tpK, minRR: r.cfg.minRR, minTfs: r.cfg.minTfs } : null,
    // Если после отбора настройки меняли, они могли разойтись: это видно по флагу и помогает не доверять такой записи при подборе.
    changedSinceScan: !!(r.cfg && profile && (r.cfg.stopK !== profile.cfg.stopK || r.cfg.tpK !== profile.cfg.tpK || r.cfg.minRR !== profile.cfg.minRR)),
    mainTf: r.mainTf || null, tfs: r.tfs || null, consensus: r.consensus ?? null, volRatio: r.volRatio ?? null, atrPct: r.atrPct ?? null,
    structure: s ? { ok: s.ok ?? null, quality: s.quality || null, last: s.last ? { type: s.last.type, dir: s.last.dir, age: s.last.age } : null, support: s.support ?? null } : null,
  };
}

// Итог сделки при закрытии: чем закончилась (тейк, стоп или вручную), сколько длилась, результат в R и в процентах, лучший и худший ход цены.
export function outcomeOf(rec, exit, exitMs, note, extra = {}) {
  const d = rec.dir === 'short' ? -1 : 1, text = String(note || '');
  const kind = /^Автоматически закрыто по тейку/.test(text) ? 'tp' : /^Автоматически закрыто по стопу/.test(text) ? 'stop' : 'manual';
  const start = Date.parse(rec.ts), stop0 = rec.stop0 != null ? +rec.stop0 : +rec.stop, tp0 = rec.tp0 != null ? +rec.tp0 : +rec.tp;
  const risk = Math.abs(rec.price - stop0) || 1;
  const frac = (x) => (Number.isFinite(+x) ? +x : null);
  const mfe = frac(extra.mfe), mae = frac(extra.mae);
  return {
    v: 1, kind, durationH: Number.isFinite(start) && Number.isFinite(exitMs) ? Math.max(0, (exitMs - start) / 36e5) : null,
    pnlR: (d * (exit - rec.price)) / risk, pnlPct: d * (exit / rec.price - 1) * 100, stop0, tp0, moves: (rec.moves || []).length,
    mfePct: mfe != null ? mfe * 100 : null, maePct: mae != null ? mae * 100 : null,
    mfeR: mfe != null ? (mfe * rec.price) / risk : null, maeR: mae != null ? (mae * rec.price) / risk : null,
  };
}

const clsOf = (r) => (r.setup && r.setup.cls) || (r.market === 'crypto' ? 'crypto' : 'stock');

// Одна запись журнала → плоская строка для таблицы. resultOf даёт деньги с комиссиями (journal.resultOf).
export function rowOf(r, resultOf) {
  const s = r.setup || null, o = r.outcome || null, res = r.status === 'closed' && resultOf ? resultOf(r) : null, p = s && s.profile;
  const L = r.lights || {};
  return {
    ts: r.ts, market: r.market, symbol: r.symbol, dir: r.dir, price: r.price, stop: r.stop, tp: r.tp, qty: r.qty ?? '', consensus: r.consensus ?? '',
    macd: L.macd ?? '', ema: L.ema ?? '', rsi: L.rsi ?? '', status: r.status, exit: r.exit ?? '', pnlR: r.pnlR ?? '', pnlPct: r.pnlPct ?? '',
    cls: clsOf(r), horizon: r.horizon || (s && s.horizon) || '', stopK: p ? p.cfg.stopK : (s && s.scan ? s.scan.stopK : ''), tpK: p ? p.cfg.tpK : (s && s.scan ? s.scan.tpK : ''),
    minRR: p ? p.cfg.minRR : '', custom: s ? (s.custom ? 1 : 0) : '', hash: s && s.hash ? s.hash : '',
    emaP: p ? [p.ind.ema.p1, p.ind.ema.p2, p.ind.ema.p3].join('/') : '', rsiPeriod: p ? p.ind.rsi.period : '', tfs: p ? p.cfg.tfs.map(([t, w]) => t + ':' + w).join(' ') : '',
    structure: s && s.structure ? (s.structure.last ? s.structure.last.type + (s.structure.last.dir === 1 ? '↑' : '↓') : 'нет') + (s.structure.quality ? ' ' + s.structure.quality : '') : '',
    exitKind: o ? o.kind : '', durationH: o && o.durationH != null ? +o.durationH.toFixed(2) : '', mfeR: o && o.mfeR != null ? +o.mfeR.toFixed(2) : '', maeR: o && o.maeR != null ? +o.maeR.toFixed(2) : '',
    net: res ? +res.net.toFixed(2) : '', currency: res ? res.cur : '',
  };
}

// Первые 16 колонок совпадают со старым CSV журнала, дальше идут новые.
export const ROW_KEYS = ['ts', 'market', 'symbol', 'dir', 'price', 'stop', 'tp', 'qty', 'consensus', 'macd', 'ema', 'rsi', 'status', 'exit', 'pnlR', 'pnlPct',
  'cls', 'horizon', 'stopK', 'tpK', 'minRR', 'custom', 'hash', 'emaP', 'rsiPeriod', 'tfs', 'structure', 'exitKind', 'durationH', 'mfeR', 'maeR', 'net', 'currency'];

const cell = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCsv = (rows) => [ROW_KEYS.join(';')].concat(rows.map((x) => ROW_KEYS.map((k) => cell(x[k])).join(';'))).join('\n');

const settingsLabel = (s) => {
  if (!s || !s.profile) return 'нет данных о настройках';
  const p = s.profile;
  return `${s.custom ? 'свои' : 'стандартные'}: стоп ${p.cfg.stopK}×ATR, тейк ${p.cfg.tpK}×ATR, EMA ${p.ind.ema.p1}/${p.ind.ema.p2}/${p.ind.ema.p3}, RSI ${p.ind.rsi.period}`;
};

// Сводка по закрытым сделкам: для каждого класса, горизонта и набора настроек число сделок, доля прибыльных, средний результат в R и чем закрывались.
// Деньги не суммируются (у классов разные валюты), сравнение идёт в R. До 10 сделок вывод помечается как ненадёжный.
export function groupReport(records) {
  const map = new Map();
  for (const r of records) {
    if (r.status !== 'closed' || !Number.isFinite(+r.pnlR)) continue;
    const s = r.setup || null, cls = clsOf(r), hz = r.horizon || (s && s.horizon) || '—', hash = s && s.hash ? s.hash : 'none', key = cls + '|' + hz + '|' + hash;
    let g = map.get(key);
    if (!g) { g = { key, cls, horizon: hz, hash, label: settingsLabel(s), n: 0, wins: 0, sumR: 0, sumDur: 0, nDur: 0, tp: 0, stop: 0, manual: 0 }; map.set(key, g); }
    g.n++; g.sumR += +r.pnlR; if (+r.pnlR > 0) g.wins++;
    const o = r.outcome; if (o) { g[o.kind] = (g[o.kind] || 0) + 1; if (o.durationH != null) { g.sumDur += o.durationH; g.nDur++; } } else g.manual++;
  }
  return [...map.values()].map((g) => ({ ...g, winRate: g.wins / g.n, avgR: g.sumR / g.n, avgDurationH: g.nDur ? g.sumDur / g.nDur : null, reliable: g.n >= 10 })).sort((a, b) => b.n - a.n);
}

export const exportJson = (records, profiles, now = new Date()) => JSON.stringify({ app: 'InvestGlass', kind: 'journal', saved: now.toISOString(), profiles: profiles || {}, records }, null, 2);
