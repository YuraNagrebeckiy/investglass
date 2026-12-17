// Автомат уровней отбора (этап 2): хранит последний уровень каждой пары «актив + горизонт», фиксирует переходы и решает, когда нужно уведомление.
// Вход: результаты classify() из tiers.js. Модуль чистый: время, хранилище и список результатов передаются снаружи, поэтому всё проверяется тестами.
// Правила: повышение уровня сразу; понижение только после downConfirm подряд худших проверок (критическая новость против: сразу); тот же уровень повторно не сообщается,
// пока не изменится отпечаток состояния и не пройдёт minUpdateMs (критическая новость обходит паузу); без свежей котировки уровень не понижается и не обновляется.
export const RANK = { REJECTED: 0, WATCH: 1, POTENTIAL: 2, TOP: 3 };
export const OPTS = { downConfirm: 2, minUpdateMs: 30 * 60e3, reentryMs: 60 * 60e3, expireMs: 24 * 3600e3, maxHistory: 500 };
export const STORE_KEY = 'tiers_state';
export const keyOf = (market, id, hz) => `${market}:${id}:${hz}`;
export const emptyState = () => ({ v: 1, items: {}, history: [], drops: {} });

export function restore(raw) {
  try {
    const s = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (s && s.v === 1 && s.items && typeof s.items === 'object' && Array.isArray(s.history)) return { v: 1, items: s.items, history: s.history.slice(-OPTS.maxHistory), drops: s.drops && typeof s.drops === 'object' ? s.drops : {} };
  } catch { /* повреждённые данные: начинаем заново */ }
  return emptyState();
}
// Состояние хранится только на устройстве (ключ без префикса ig_, чтобы не раздувать синхронизацию аккаунта).
export function load(storage, key = STORE_KEY) { try { return restore(storage.getItem(key)); } catch { return emptyState(); } }
export function save(storage, state, key = STORE_KEY) { try { storage.setItem(key, JSON.stringify(state)); return true; } catch { return false; } }

const snapOf = (res) => ({ tech: res.techScore, news: (res.news && res.news.verdict) || 'none', confirm: res.counts ? res.counts.confirm : null, against: res.counts ? res.counts.against : null, gate: !!(res.fingerprint && /\|g1$/.test(res.fingerprint)) });
const NEWS_RU = { confirm: 'поддерживают', against: 'против', neutral: 'нейтральны', none: 'нет оценки' };
function diffText(a, b) {
  if (!a) return '';
  const p = [];
  if (a.tech !== b.tech) p.push(`оценка ${a.tech}→${b.tech}`);
  if (a.confirm !== b.confirm) p.push(`подтверждают ${a.confirm}→${b.confirm}`);
  if (a.against !== b.against) p.push(`против ${a.against}→${b.against}`);
  if (a.news !== b.news) p.push(`новости: ${NEWS_RU[a.news]}→${NEWS_RU[b.news]}`);
  if (a.gate !== b.gate) p.push(b.gate ? 'правила входа автоторговли пройдены' : 'правила входа автоторговли не пройдены');
  return p.join('; ');
}

// Меняет переданное состояние. Возвращает { notify: [...], held }.
export function step(state, key, res, now, opts = {}) {
  const o = { ...OPTS, ...opts }, out = { notify: [], held: null }, it = state.items[key], rank = RANK[res.tier] || 0, snap = snapOf(res);
  const rec = (kind, from, to, reason = '', fromDir = null) => { state.history.push({ at: now, key, kind, from, to, dir: res.dir, fromDir, tech: res.techScore, reason }); if (state.history.length > o.maxHistory) state.history.splice(0, state.history.length - o.maxHistory); };
  const note = (kind, from, reason = '') => out.notify.push({ kind, key, tier: res.tier, from, dir: res.dir, tech: res.techScore, missing: res.missing || [], why: res.why || '', reason, at: now });
  if (!it) {
    if (rank === 0) return out;
    const d = state.drops[key], silent = res.tier === 'WATCH' && d && now - d < o.reentryMs;
    state.items[key] = { key, tier: res.tier, dir: res.dir, since: now, updatedAt: now, snap, sentSnap: snap, pendingDown: null, sentFp: silent ? null : res.fingerprint, sentAt: silent ? 0 : now };
    rec('enter', null, res.tier, silent ? 'повторное появление в наблюдении' : '');
    if (!silent) note('enter', null);
    delete state.drops[key];
    return out;
  }
  if (res.quote && res.quote.fresh === false) { out.held = 'quote'; return out; }
  if (rank > 0 && res.dir && it.dir && res.dir !== it.dir) {
    const why = `направление изменилось: ${it.dir} → ${res.dir}`;
    rec('cancel', it.tier, null, why, it.dir); note('cancel', it.tier, why);
    delete state.items[key];
    const r = step(state, key, res, now, opts);
    out.notify.push(...r.notify); return out;
  }
  const prevSnap = it.sentSnap || it.snap;
  it.dir = res.dir || it.dir; it.updatedAt = now; it.snap = snap;
  const cur = RANK[it.tier];
  if (rank > cur) {
    rec('up', it.tier, res.tier, diffText(prevSnap, snap)); note('up', it.tier, diffText(prevSnap, snap));
    Object.assign(it, { tier: res.tier, pendingDown: null, sentFp: res.fingerprint, sentAt: now, sentSnap: snap });
    return out;
  }
  if (rank === cur) {
    it.pendingDown = null;
    if (res.fingerprint !== it.sentFp) {
      const critical = snap.news === 'against' && prevSnap && prevSnap.news !== 'against';
      if (critical || now - it.sentAt >= o.minUpdateMs) {
        const why = diffText(prevSnap, snap) || 'состояние изменилось';
        rec('update', it.tier, it.tier, why); note('update', it.tier, why);
        it.sentFp = res.fingerprint; it.sentAt = now; it.sentSnap = snap;
      }
    }
    return out;
  }
  const critical = snap.news === 'against' && prevSnap && prevSnap.news !== 'against';
  const n = (it.pendingDown ? it.pendingDown.n : 0) + 1;
  it.pendingDown = { n, tier: res.tier };
  if (!(critical || n >= o.downConfirm)) { out.pending = n; return out; }
  const why = (res.reasons && res.reasons[0]) || diffText(prevSnap, snap) || '';
  if (rank === 0) { rec('dropped', it.tier, 'REJECTED', why); note('dropped', it.tier, why); delete state.items[key]; state.drops[key] = now; return out; }
  rec('down', it.tier, res.tier, why); note('down', it.tier, why);
  Object.assign(it, { tier: res.tier, pendingDown: null, sentFp: res.fingerprint, sentAt: now, sentSnap: snap });
  return out;
}

// results: [{ key, res }] свежего просмотра. opts.scope(key) ограничивает, какие сохранённые активы считаются просмотренными (например, один горизонт и рынок).
// opts.failed: ключи, по которым данные не загрузились (уровень не меняется). Активы из scope, которых нет в results, считаются выбывшими (понижение с подтверждением).
export function observe(state, results, now, opts = {}) {
  const o = { ...OPTS, ...opts }, next = JSON.parse(JSON.stringify(state)), notify = [], seen = new Set(), held = [], failed = opts.failed || new Set();
  for (const { key, res } of results) { seen.add(key); const r = step(next, key, res, now, o); notify.push(...r.notify); if (r.held) held.push(key); }
  for (const key of Object.keys(next.items)) {
    if ((opts.scope && !opts.scope(key)) || seen.has(key) || failed.has(key)) continue;
    const it = next.items[key];
    const gone = { tier: 'REJECTED', dir: it.dir, techScore: null, fingerprint: 'gone', missing: [], why: '', reasons: ['Актив больше не проходит отбор'], news: { verdict: 'none' }, quote: { fresh: true } };
    notify.push(...step(next, key, gone, now, o).notify);
  }
  for (const [key, it] of Object.entries(next.items)) if (now - it.updatedAt > o.expireMs) { next.history.push({ at: now, key, kind: 'expired', from: it.tier, to: null, dir: it.dir, tech: null, reason: 'нет свежих данных более суток' }); delete next.items[key]; }
  for (const [key, at] of Object.entries(next.drops)) if (now - at > o.reentryMs * 24) delete next.drops[key];
  return { state: next, notify, held };
}

export function summary(state) {
  const c = { WATCH: 0, POTENTIAL: 0, TOP: 0 };
  for (const it of Object.values(state.items)) if (c[it.tier] !== undefined) c[it.tier]++;
  return { counts: c, total: c.WATCH + c.POTENTIAL + c.TOP };
}
export const recent = (state, n = 20) => state.history.slice(-n).reverse();
export const historyOf = (state, key) => state.history.filter((h) => h.key === key);
