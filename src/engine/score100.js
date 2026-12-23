// Единая шкала качества сигнала 0–100 для входа (версия 1). Чистые функции без сети и хранилища.
// Принцип: ОТКАЗ, если индикатор фиксирует факт против сделки (тренд, импульс, структура, место до цели, объём, новости против); МИНУС или меньше баллов, если он говорит о риске, запоздалом входе или неопределённости.
// Основной таймфрейм обязан быть полностью зелёным (это проверяет ядро), поэтому EMA, MACD и RSI основного ТФ дают сразу 30 баллов; различают сигналы остальные факторы.
// Подтверждающий таймфрейм: красных индикаторов ядро не допускает вообще. Без значимых новостей максимум 95: отсутствие новостей не считается подтверждением.
import { horizonSpec } from './horizons.js';

const fin = Number.isFinite;
export const SCORE_DEFAULTS = { minScore: 75, adxFlat: 20, adxTrend: 25, rsiWeak: 40, minLevelAtr: 1.5 };
export const MAX = { ema: 15, macd: 10, rsi: 5, confirm: 5, structure: 15, levels: 10, volume: 10, adx: 8, rr: 8, news: 10, entry: 4 };
export const NAMES = { ema: 'EMA', macd: 'MACD', rsi: 'RSI', confirm: 'подтверждающий ТФ', structure: 'структура', levels: 'уровни', volume: 'объём', adx: 'ADX', rr: 'RR', news: 'новости', entry: 'точка входа' };
export const scoreLabel = (s) => (s >= 90 ? 'очень хороший' : s >= 75 ? 'хороший' : s >= 60 ? 'наблюдение' : 'отсев');

const light = (l, w) => (l === 'green' ? w : l === 'yellow' ? w / 2 : 0);
const rsiState = (v, dir, over, weak) => { if (!fin(v)) return null; const x = dir === 'short' ? 100 - v : v; return x < weak ? 'weak' : x > over ? 'hot' : 'ok'; };

// an: результат analyzeHorizon с вердиктом LONG или SHORT. o: { news: { verdict }, levelAtr, minLevelAtr, adxFlat, adxTrend, rsiWeak }.
// Возвращает { ok, refuse: { reason, text } | null, score, label, parts, penalties, lacks }.
export function scoreSignal(an, price, o = {}) {
  const c = { ...SCORE_DEFAULTS };
  for (const k of Object.keys(SCORE_DEFAULTS)) if (fin(o[k])) c[k] = o[k];
  const dir = an.dir, r = an.spec.roles, T = an.tfs || {}, P = T[r.primary], C = T[r.confirm], E = T[r.entry], x = an.ext || {}, pl = an.plan || {}, d = dir === 'short' ? -1 : 1;
  let over = 75; try { over = horizonSpec(an.market, an.hz).rsiOver || 75; } catch { /* значение по умолчанию */ }
  const L = (t) => (t && t.lights && t.lights[dir]) || {};
  const parts = {}, penalties = [];
  const stop = (reason, text) => ({ ok: false, refuse: { reason, text }, score: null, label: null, parts, penalties, lacks: '' });

  const lp = L(P);
  parts.ema = light(lp.ema, MAX.ema); parts.macd = light(lp.macd, MAX.macd); parts.rsi = light(lp.rsi, MAX.rsi);
  const lc = L(C), lcs = [lc.ema, lc.macd, lc.rsi];
  if (lcs.includes('red')) return stop('confirm_red', `На подтверждающем ${r.confirm} есть красный индикатор против сделки`);
  parts.confirm = lcs.every((v) => v === 'green') ? MAX.confirm : MAX.confirm / 2;

  const a = x.adx;
  if (a && fin(a.adx)) {
    const aligned = d * (a.pdi - a.mdi) > 0;
    if (a.adx < c.adxFlat) return stop('adx_flat', `ADX ${a.adx.toFixed(0)}: выраженного тренда нет (ниже ${c.adxFlat}), сигналы EMA и MACD в боковике ненадёжны`);
    if (a.adx >= c.adxTrend && !aligned) return stop('adx_against', `ADX ${a.adx.toFixed(0)}: тренд есть, но направлен против сделки`);
    parts.adx = a.adx >= c.adxTrend ? MAX.adx : 3;
  } else parts.adx = MAX.adx / 2;

  const vr = P && P.values && P.values.volRatio;
  if (fin(vr)) {
    if (vr < 0.5) return stop('volume', `Объём ${vr.toFixed(2)}× от среднего, ниже 0,5`);
    if (vr >= 1) parts.volume = MAX.volume;
    else if (vr >= 0.8) parts.volume = MAX.volume / 2;
    else { parts.volume = 0; penalties.push({ id: 'volume', points: -3, text: `объём ${vr.toFixed(2)}× от среднего` }); }
  } else parts.volume = MAX.volume / 2;

  const s = x.struct;
  if (s && s.ok === false) return stop('structure', `Структура рынка не подтверждает вход: ${(s.reasons || []).join(' ') || 'нет данных о пробое'}`);
  parts.structure = !s || s.ok == null ? 7 : s.quality === 'pullback' ? MAX.structure : 10;

  const near = fin(o.levelAtr) ? o.levelAtr : null;
  if (near !== null && near < c.minLevelAtr) return stop('level', `Ближайший встречный уровень всего в ${near.toFixed(1)} ATR, нужно не меньше ${c.minLevelAtr}`);
  parts.levels = !x.levels ? MAX.levels / 2 : near === null || near >= 2 ? MAX.levels : MAX.levels / 2;

  const rr = pl.rrNet, mn = pl.minRR;
  if (fin(rr) && fin(mn) && rr < mn) return stop('rr', `Прибыль к риску после комиссий ${rr.toFixed(2)} ниже ${mn}`);
  parts.rr = fin(rr) && fin(mn) && rr >= mn + 0.5 ? MAX.rr : MAX.rr / 2;

  const nv = o.news && o.news.verdict;
  if (nv === 'against') return stop('news_against', 'Новости против направления сделки');
  parts.news = nv === 'confirm' ? MAX.news : MAX.news / 2;

  if (!E) parts.entry = MAX.entry / 2;
  else {
    const le = L(E);
    if (le.ema === 'red' || le.macd === 'red') return stop('entry_red', `На ${r.entry} красный ${le.ema === 'red' ? 'EMA' : 'MACD'} против сделки: момент входа неудачный`);
    if (le.rsi === 'red') {
      if (rsiState(E.values && E.values.rsi, dir, over, c.rsiWeak) !== 'hot') return stop('entry_red', `На ${r.entry} RSI слабый против сделки`);
      parts.entry = MAX.entry / 2; penalties.push({ id: 'entry_rsi', points: -2, text: `RSI перегрет на ${r.entry}` });
    } else parts.entry = MAX.entry;
  }

  const sum = Object.values(parts).reduce((t, v) => t + v, 0) + penalties.reduce((t, p) => t + p.points, 0);
  const score = Math.max(0, Math.min(100, Math.round(sum)));
  const lacks = [...Object.entries(parts).map(([k, v]) => [NAMES[k], MAX[k] - v]).filter(([, m]) => m > 0).sort((p, q) => q[1] - p[1]).slice(0, 3).map(([n, m]) => `${n} −${m}`), ...penalties.map((p) => `${p.text} ${p.points}`)].join(', ');
  return { ok: true, refuse: null, score, label: scoreLabel(score), parts, penalties, lacks };
}
