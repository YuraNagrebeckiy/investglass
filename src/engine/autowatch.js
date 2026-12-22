// Наблюдение за сигналами автоторговли: что стало с каждым кандидатом из «Общего анализа» (вошла, отказ с причиной, не дошла до анализа, ждёт проверки).
// Источники: сообщения прохода автоторговли (то, что видно в строке активности панели), позиции и журнал решений хранилища автоторговли. Чистые функции без страницы.
const CAP = 150;
const nameKey = (name, hz) => `${name}|${hz}`;
export const keyOf = (c) => nameKey(c.name || c.id, c.hz);

// Разбор сообщений прохода. st: { cur } хранится между вызовами; возвращает записи наблюдений { name, hz, at, kind, text }.
// kind: open (вошла), reject (отказ по условиям входа), limit (сигнал принят, сделку не открыли), skip (не дошла до анализа).
export function feed(st, raw, now = Date.now()) {
  const t = String(raw || '').replace(/^▶\s*/, '').trim(), out = [];
  const flush = () => {
    const c = st.cur;
    st.cur = null;
    if (!c || c.done) return;
    if (!c.analyzed) out.push({ name: c.name, hz: c.hz, at: now, kind: 'skip', text: 'не дошла до анализа: нет свободных мест для сделок или счёт этого рынка выключен' });
    else out.push({ name: c.name, hz: c.hz, at: now, kind: 'limit', text: 'сигнал принят, но сделка не открыта: сумма вне лимитов или не хватает свободных денег (причина в «Решениях и отказах»)' });
  };
  let m;
  if ((m = /^Проверяю (\d+) из (\d+): (.+), ([^,]+)\.$/.exec(t))) { flush(); st.cur = { name: m[3], hz: m[4], analyzed: false, done: false }; }
  else if (/^Анализирую .+: пересчитываю/.test(t)) { if (st.cur) st.cur.analyzed = true; }
  else if ((m = /^(.+): вход отклонён — (.+)\.$/.exec(t))) { const c = st.cur && st.cur.name === m[1] ? st.cur : null; out.push({ name: m[1], hz: c ? c.hz : null, at: now, kind: 'reject', text: m[2] }); if (c) c.done = true; }
  else if ((m = /^(.+): виртуальная позиция открыта \((Long|Short)\)\.$/.exec(t))) { const c = st.cur && st.cur.name === m[1] ? st.cur : null; out.push({ name: m[1], hz: c ? c.hz : null, at: now, kind: 'open', text: 'вошла: виртуальная позиция ' + m[2] }); if (c) c.done = true; }
  else if (/^Проход завершён/.test(t) || /^Лимит новых входов/.test(t)) flush();
  return out;
}

// Запись наблюдений в словарь (новее заменяет старое), размер ограничен.
export function mergeObs(map, list) {
  const next = { ...(map || {}) };
  for (const o of list) if (o.hz) next[nameKey(o.name, o.hz)] = { at: o.at, kind: o.kind, text: o.text };
  const keys = Object.keys(next);
  if (keys.length > CAP) for (const k of keys.sort((a, b) => next[a].at - next[b].at).slice(0, keys.length - CAP)) delete next[k];
  return next;
}

// Строки таблицы. cands: [{ market, id, name, hz, dir }]; obs: словарь наблюдений; positions: позиции обоих счетов; decisions: журнал решений обоих счетов.
export function rowsOf({ cands = [], obs = {}, positions = [], decisions = [], scanAt = 0 }) {
  return cands.map((c) => {
    const base = { name: c.name || c.id, id: c.id, hz: c.hz, dir: c.dir, market: c.market };
    const pos = positions.filter((p) => !p.archived && p.symbol === c.id && (!p.hz || p.hz === c.hz));
    const open = pos.find((p) => p.status !== 'closed');
    if (open) return { ...base, status: 'open', text: `в сделке: ${open.dir === 'short' ? 'Short' : 'Long'}, вход ${open.entry}`, at: (open.openedAt || open.fillT || 0) * 1000 };
    const closed = pos.filter((p) => p.status === 'closed' && (p.exitT || 0) * 1000 >= scanAt).sort((a, b) => (b.exitT || 0) - (a.exitT || 0))[0];
    const events = [];
    if (closed) events.push({ at: closed.exitT * 1000, status: 'closed', text: `закрыта${closed.exitReason ? ': ' + closed.exitReason : ''}, итог ${Number.isFinite(closed.net) ? Math.round(closed.net * 100) / 100 : '—'}` });
    const o = obs[keyOf(c)];
    if (o) events.push({ at: o.at, status: o.kind === 'open' ? 'open' : o.kind, text: o.text });
    const d = decisions.filter((x) => x.key === `${c.market}:${c.id}:${c.hz}` && String(x.kind).startsWith('skip:')).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
    if (d) events.push({ at: d.at || 0, status: 'reject', text: d.text || d.kind });
    events.sort((a, b) => b.at - a.at);
    return events.length ? { ...base, ...events[0] } : { ...base, status: 'wait', text: 'ещё не проверялась после просмотра', at: 0 };
  });
}

export const countsOf = (rows) => rows.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
