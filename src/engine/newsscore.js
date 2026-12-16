// Оценка новостей как дополнительный индикатор для входа: расписание слотов, суточный бюджет запросов, разбор ответа модели и сводная оценка актива.
// Чистые функции без обращения к странице. Оценка заголовка: от -2 (сильно негативно для цены) до +2 (сильно позитивно).
export const MSK = 3 * 3600e3;
export const REL_W = { asset: 1, sector: 0.5, macro: 0.25 };
export const HALF_H = { short: 12, mid: 24, long: 48 };
export const DEFAULTS = {
  enabled: true, daily: 50, reserve: 12, paid: false, hideAgainst: false,
  slots: [{ t: '09:30', n: 10 }, { t: '13:30', n: 10 }, { t: '18:30', n: 10 }, { t: '22:30', n: 8 }],
  models: ['~recursive/flint-latest:free', 'openrouter/free', 'mistralai/ministral-14b-2512'],
};
export const isFree = (id) => /:free$/.test(id) || id === 'openrouter/free';

export const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
export const mskDay = (ms) => new Date(ms + MSK).toISOString().slice(0, 10);
export const mskHm = (ms) => new Date(ms + MSK).toISOString().slice(11, 16);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function parseSlots(text) {
  const out = [];
  for (const part of String(text || '').split(/[,;\n]+/)) {
    const m = part.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{1,2}))?$/);
    if (!m) continue;
    const h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) continue;
    out.push({ t: String(h).padStart(2, '0') + ':' + m[2], n: clamp(+m[3] || 8, 1, 30) });
  }
  return out.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}
export const slotsText = (slots) => slots.map((s) => `${s.t}:${s.n}`).join(', ');

// Ближайший наступивший и ещё не выполненный слот текущих московских суток.
export function dueSlot(now, slots, doneKeys = []) {
  const day = mskDay(now), hm = mskHm(now);
  let due = null;
  for (const s of [...slots].sort((a, b) => (a.t < b.t ? -1 : 1))) if (s.t <= hm) due = s;
  if (!due) return null;
  const key = day + ' ' + due.t;
  return doneKeys.includes(key) ? null : { ...due, key };
}
export function nextSlot(now, slots) {
  const hm = mskHm(now), sorted = [...slots].sort((a, b) => (a.t < b.t ? -1 : 1));
  const nx = sorted.find((s) => s.t > hm);
  return nx ? { ...nx, tomorrow: false } : sorted[0] ? { ...sorted[0], tomorrow: true } : null;
}
// Сколько запросов можно потратить: слот не больше своей доли, ручное обновление может брать резерв.
export function allowance(slotN, used, daily, reserve, manual = false) {
  return Math.max(0, Math.min(slotN, daily - (manual ? 0 : reserve) - used));
}
export const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
export const hid = (x) => String(x.u || x.t || '').slice(0, 200);

export function buildMessages(batch, now = Date.now()) {
  const sys = 'Ты аналитик новостей для трейдера. Для каждого заголовка оцени влияние на цену указанного актива в ближайшие дни: s от -2 (сильно негативно) до +2 (сильно позитивно), 0 если нейтрально или неясно. '
    + 'rel: "asset" если заголовок прямо про этот актив или его эмитента, "sector" если про его отрасль или группу активов, "macro" если про рынок и экономику в целом. w: причина до 10 слов по-русски. '
    + 'Оценивай только по тексту заголовка, ничего не выдумывай. Ответ строго один JSON без пояснений: {"assets":[{"k":"<k>","items":[{"i":<номер>,"s":<число>,"rel":"asset","w":"<причина>"}]}]}.';
  const data = batch.map((a) => ({ k: a.k, name: a.name, market: a.market, h: a.h.map((x, i) => ({ i, t: x.t, ago_h: x.d ? Math.max(0, Math.round((now - x.d * 1000) / 3600e3)) : null })) }));
  return [{ role: 'system', content: sys }, { role: 'user', content: JSON.stringify(data) }];
}

export function parseReply(text, batch) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let j;
  try { j = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  if (!j || !Array.isArray(j.assets)) return null;
  const out = new Map();
  for (const it of j.assets) {
    const asset = batch.find((x) => x.k === (it && it.k));
    if (!asset || !Array.isArray(it.items)) continue;
    const rows = [];
    for (const r of it.items) {
      const i = Number(r && r.i), v = Number(r && r.s);
      if (!Number.isInteger(i) || i < 0 || i >= asset.h.length || !Number.isFinite(v)) continue;
      rows.push({ i, s: clamp(Math.round(v), -2, 2), rel: REL_W[r.rel] ? r.rel : 'asset', w: String(r.w || '').slice(0, 120) });
    }
    out.set(asset.k, rows);
  }
  return out.size ? out : null;
}

// Сводная оценка актива от -1 до +1: заголовки про сам актив весят больше, старые затухают, малое число заголовков снижает уверенность.
export function score(items, now, hz = 'mid') {
  const half = (HALF_H[hz] || 24) * 3600e3;
  let num = 0, den = 0, n = 0;
  for (const it of items || []) {
    if (!Number.isFinite(it.s)) continue;
    const age = it.d ? Math.max(0, now - it.d * 1000) : 24 * 3600e3;
    const w = (REL_W[it.rel] ?? 1) * Math.pow(0.5, age / half);
    num += (w * it.s) / 2; den += w; n++;
  }
  if (!n || den <= 0) return null;
  return { score: Math.round((num / den) * (den / (den + 1)) * 100) / 100, n };
}
export const label = (sc) => (sc == null ? 'none' : sc >= 0.25 ? 'pos' : sc <= -0.25 ? 'neg' : 'neu');
export const align = (dir, sc) => (sc == null ? null : dir === 'short' ? -sc : sc);
export function verdict(dir, sc) {
  const a = align(dir, sc);
  if (a == null) return 'none';
  return a <= -0.4 ? 'against' : a >= 0.25 ? 'confirm' : 'neutral';
}
export const adjusted = (consensusPct, dir, sc, weight = 15) => (sc == null || !Number.isFinite(consensusPct) ? consensusPct : clamp(Math.round(consensusPct + weight * align(dir, sc)), 0, 100));
