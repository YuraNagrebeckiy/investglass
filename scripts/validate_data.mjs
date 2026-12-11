// Проверка копий рынков перед публикацией: структура, число инструментов, порядок и правильность свечей, возраст данных.
// Повреждённая копия заменяется последней хорошей версией из git, возраст данных записывается в data/quality.json (зелёный, жёлтый, красный).
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

// green и yellow в часах: до green данные свежие, до yellow допустимы для предварительного анализа, дальше красные.
export const RULES = { crypto: { min: 15, green: 6, yellow: 24 }, stocks: { min: 20, green: 30, yellow: 96 }, funds: { min: 8, green: 30, yellow: 96 } };

export function checkRows(rows) {
  let bad = 0, total = 0, prev = -Infinity;
  for (const r of rows) {
    total++;
    const [t, o, h, l, c] = r;
    if (![t, o, h, l, c].every(Number.isFinite) || o <= 0 || c <= 0 || h < Math.max(o, c) || l > Math.min(o, c) || t <= prev) bad++;
    prev = Number.isFinite(t) ? Math.max(prev, t) : prev;
  }
  return { bad, total };
}

export function checkMarket(j, kind, now = Date.now()) {
  const rule = RULES[kind], problems = [];
  if (!j || j.ok !== true || !Array.isArray(j.list) || !j.candles || typeof j.candles !== 'object') return { status: 'invalid', ageH: NaN, count: 0, problems: ['нет обязательных полей ok, list, candles'] };
  const count = j.list.length;
  if (count < rule.min) problems.push(`инструментов ${count}, нужно не меньше ${rule.min}`);
  const withData = j.list.filter((x) => j.candles[x.id + '|1d'] || j.candles[x.id + '|4h']).length;
  if (count && withData < count * 0.8) problems.push(`свечи есть только у ${withData} из ${count}`);
  let bad = 0, total = 0;
  for (const rows of Object.values(j.candles)) { if (!Array.isArray(rows)) { bad++; total++; continue; } const r = checkRows(rows); bad += r.bad; total += r.total; }
  if (!total) problems.push('нет ни одной свечи'); else if (bad / total > 0.02) problems.push(`некорректных свечей ${bad} из ${total}`);
  const ts = Date.parse(j.updated);
  if (!Number.isFinite(ts)) problems.push('нет даты обновления');
  const ageH = Number.isFinite(ts) ? (now - ts) / 36e5 : NaN;
  if (problems.length) return { status: 'invalid', ageH, count, problems };
  return { status: ageH <= rule.green ? 'green' : ageH <= rule.yellow ? 'yellow' : 'red', ageH, count, problems: [] };
}

function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } }
function committed(p) { try { return JSON.parse(execFileSync('git', ['show', 'HEAD:' + p], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })); } catch { return null; } }

export function run(now = Date.now()) {
  const report = { updated: new Date(now).toISOString(), sources: {} };
  for (const kind of Object.keys(RULES)) {
    const p = `data/market-${kind}.json`;
    let res = checkMarket(readJson(p), kind, now), restored = false;
    if (res.status === 'invalid') {
      const prev = checkMarket(committed(p), kind, now);
      if (prev.status !== 'invalid') { fs.writeFileSync(p, JSON.stringify(committed(p))); restored = true; res = { ...prev, problems: ['восстановлена последняя хорошая копия'] }; }
      else res.status = 'red';
    }
    report.sources[kind] = { status: res.status, ageHours: Number.isFinite(res.ageH) ? Math.round(res.ageH * 10) / 10 : null, count: res.count, problems: res.problems, restored };
    console.log(`validate ${kind}: ${res.status}, возраст ${report.sources[kind].ageHours} ч, инструментов ${res.count}${res.problems.length ? ', ' + res.problems.join('; ') : ''}`);
  }
  const st = Object.values(report.sources).map((x) => x.status);
  report.overall = st.includes('red') ? 'red' : st.includes('yellow') ? 'yellow' : 'green';
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync('data/quality.json', JSON.stringify(report, null, 1) + '\n');
  return report;
}

if (process.argv[1] && process.argv[1].endsWith('validate_data.mjs')) run();
