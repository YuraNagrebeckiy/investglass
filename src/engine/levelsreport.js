// Сравнение «рекомендация приложения и ваш вход» и «как вели себя показатели»: по закрытым сделкам журнала.
// Результат в R (доли начального риска), поэтому сделки разных активов и валют сопоставимы. Меньше 10 сделок в группе: выводов делать рано.
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const rate = (a) => (a.length ? a.filter((x) => x > 0).length / a.length : null);
const stat = (rows) => { const r = rows.map((x) => +x.pnlR); return { n: rows.length, avgR: avg(r), winRate: rate(r), reliable: rows.length >= 10 }; };

export function compareReport(records) {
  const closed = (records || []).filter((r) => r && r.status === 'closed' && Number.isFinite(+r.pnlR));
  const withLv = closed.filter((r) => r.levels && typeof r.levels.edited === 'boolean');
  const edited = withLv.filter((r) => r.levels.edited), kept = withLv.filter((r) => !r.levels.edited);
  const widerStop = edited.filter((r) => (r.levels.stopDiff && r.levels.stopDiff.pct != null ? (r.dir === 'short' ? r.levels.stopDiff.pct > 0 : r.levels.stopDiff.pct < 0) : false));
  const lights = {};
  for (const k of ['macd', 'ema', 'rsi']) {
    lights[k] = {};
    for (const c of ['green', 'yellow', 'red']) lights[k][c] = stat(closed.filter((r) => r.exitSnapshot && r.exitSnapshot.lights && r.exitSnapshot.lights[k] === c));
  }
  const snaps = closed.filter((r) => r.exitSnapshot && r.exitSnapshot.lights);
  const flipped = snaps.filter((r) => r.exitSnapshot.changed && r.exitSnapshot.changed.length);
  return {
    total: closed.length, withLevels: withLv.length, kept: stat(kept), edited: stat(edited), widerStop: stat(widerStop),
    lights, snapshots: snaps.length, flipped: stat(flipped), notFlipped: stat(snaps.filter((r) => !(r.exitSnapshot.changed && r.exitSnapshot.changed.length))),
  };
}
