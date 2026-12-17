// Три уровня отбора поверх аналитического ядра (analyzer.js): WATCH, POTENTIAL, TOP SIGNAL.
// Модуль ничего не пересчитывает по-своему: направление, план сделки и вердикт берутся из результата ядра (an), дополнительные данные (ADX, структура, уровни, решение входа, новости) приходят готовыми.
// TOP невозможен без вердикта ядра LONG/SHORT и без прохождения тех же правил входа (entryGate), которые использует автоторговля. Здесь нет сети и страницы, поэтому всё проверяется тестами.
export const WEIGHTS = { ema: 15, macd: 15, rsi: 10, adx: 15, volume: 15, structure: 15, levels: 15 };
export const NAMES = { ema: 'EMA', macd: 'MACD', rsi: 'RSI', adx: 'ADX', volume: 'Объём', structure: 'Структура свечей (BOS/CHoCH)', levels: 'Поддержка и сопротивление' };
// Семейства: EMA, MACD, RSI и ADX считаются от одной цены и образуют один фактор. Независимых подтверждений считаем по семействам, а не по числу индикаторов.
export const FAMILY = { ema: 'тренд', macd: 'тренд', rsi: 'тренд', adx: 'тренд', volume: 'объём', structure: 'структура', levels: 'структура' };
export const TH = { watch: 40, potential: 60, top: 75, minCoverage: 45, volTop: 1, adxTrend: 25, adxWeak: 20, srFree: 2, srBlock: 1, quoteAgeMs: 20 * 60e3, chaseAtr: 0.5 };
export const TIER_LABEL = { WATCH: 'НАБЛЮДЕНИЕ', POTENTIAL: 'ПОВЫШЕННОЕ ВНИМАНИЕ', TOP: 'TOP SIGNAL', REJECTED: 'ОТКЛОНЁН' };
export const TIER_STATUS = {
  WATCH: 'НАБЛЮДЕНИЕ. СДЕЛКУ НЕ ОТКРЫВАТЬ.',
  POTENTIAL: 'ПОВЫШЕННОЕ ВНИМАНИЕ. ТРЕБУЕТСЯ ДОПОЛНИТЕЛЬНОЕ ПОДТВЕРЖДЕНИЕ.',
  TOP: 'TOP SIGNAL. ГОТОВ К РАССМОТРЕНИЮ ВХОДА.',
  REJECTED: 'ОТКЛОНЁН. Условий для наблюдения нет.',
};
export const NO_PROB = 'Вероятность не откалибрована';
const fin = Number.isFinite, VAL = { confirm: 1, neutral: 0.5, against: 0 }, LV = { green: 1, yellow: 0, red: -1 };
const RU = { green: 'зелёный', yellow: 'жёлтый', red: 'красный' };
const row = (id, state, reason, extra = {}) => ({ id, name: NAMES[id], weight: WEIGHTS[id], family: FAMILY[id], state, value: state === 'na' ? null : VAL[state], reason, ...extra });

function lightRow(id, an, dir, th) {
  const sp = an.spec.roles, P = an.tfs[sp.primary], C = an.tfs[sp.confirm], key = id;
  const lp = P && P.lights[dir] && P.lights[dir][key], lc = C && C.lights[dir] && C.lights[dir][key];
  if (lp == null) return row(id, 'na', `нет данных на ${sp.primary}`, { tf: sp.primary });
  const s = lc == null ? LV[lp] : (LV[lp] * th.wPrimary + LV[lc] * th.wConfirm) / (th.wPrimary + th.wConfirm);
  const state = s >= th.enter ? 'confirm' : s <= -0.25 ? 'against' : 'neutral';
  const v = P.values, det = id === 'rsi' && fin(v.rsi) ? ` (RSI ${v.rsi.toFixed(0)})` : id === 'macd' && fin(v.macdHist) ? ` (гистограмма ${v.macdHist > 0 ? 'выше' : 'ниже'} нуля)` : '';
  return row(id, state, `${sp.primary}: ${RU[lp]}${det}${lc ? `; ${sp.confirm}: ${RU[lc]}` : ''}`, { tf: `${sp.primary}+${sp.confirm}` });
}
function adxRow(x, dir, tf) {
  if (!x) return row('adx', 'na', 'ADX не посчитан: мало свечей', { tf });
  const d = dir === 'short' ? -1 : 1, aligned = d * (x.pdi - x.mdi) > 0, a = x.adx.toFixed(0);
  if (x.adx >= TH.adxTrend) return row('adx', aligned ? 'confirm' : 'against', aligned ? `ADX ${a}: тренд есть, +DI/−DI по направлению сделки` : `ADX ${a}: тренд есть, но против направления сделки`, { tf });
  return row('adx', 'neutral', x.adx >= TH.adxWeak ? `ADX ${a}: тренд слабый` : `ADX ${a}: выраженного тренда нет`, { tf });
}
function volumeRow(v, tf) {
  if (!fin(v)) return row('volume', 'na', 'объёма в данных нет', { tf });
  return row('volume', v >= TH.volTop ? 'confirm' : v >= 0.5 ? 'neutral' : 'against', `${v.toFixed(2)}× от среднего за 20 свечей`, { tf, ratio: v });
}
function structRow(st, dir, tf) {
  if (!st || st.ok === null || st.ok === undefined) return row('structure', 'na', 'свечей мало для построения структуры', { tf });
  const d = dir === 'short' ? -1 : 1;
  if (!st.last) return row('structure', 'neutral', 'подтверждённых пробоев структуры пока нет', { tf });
  const nm = (st.last.type === 'CHOCH' ? 'CHoCH' : 'BOS') + (st.last.dir === 1 ? ' вверх' : ' вниз');
  if (st.last.dir !== d) return row('structure', 'against', `последний пробой ${nm} против сделки`, { tf });
  if (!st.ok) return row('structure', 'against', st.reasons.join(' '), { tf });
  return row('structure', 'confirm', `последний пробой ${nm}${st.quality === 'pullback' ? ', вход у свежей зоны' : ''}`, { tf, quality: st.quality });
}
function levelsRow(lv, dir, price, atr, tf) {
  if (!lv || !(atr > 0) || !(price > 0)) return row('levels', 'na', 'уровни не рассчитаны', { tf });
  const d = dir === 'short' ? -1 : 1, obs = (d === 1 ? lv.resistances : lv.supports) || [];
  const near = obs.map((l) => Math.abs(l.p - price) / atr).sort((a, b) => a - b)[0];
  const side = d === 1 ? 'сопротивление' : 'поддержка';
  if (near === undefined || near >= TH.srFree) return row('levels', 'confirm', near === undefined ? 'значимых уровней на пути нет' : `ближайшее ${side} в ${near.toFixed(1)} ATR`, { tf });
  if (near < TH.srBlock) return row('levels', 'against', `ближайшее ${side} всего в ${near.toFixed(1)} ATR`, { tf });
  return row('levels', 'neutral', `ближайшее ${side} в ${near.toFixed(1)} ATR`, { tf });
}

// ctx: { now, price, quoteAt, news: { verdict: confirm|against|neutral|none, items }, adx, struct, levels, gate, thresh }
export function classify(an, ctx = {}) {
  const now = fin(ctx.now) ? ctx.now : Date.now(), th = { wPrimary: 2, wConfirm: 1.5, enter: 0.5, ...(ctx.thresh || {}) };
  const out = { tier: 'REJECTED', label: TIER_LABEL.REJECTED, status: TIER_STATUS.REJECTED, dir: null, techScore: null, coverage: 0, table: [], counts: { confirm: 0, neutral: 0, against: 0, na: 0 }, families: {}, missing: [], positives: [], negatives: [], risks: [], conditions: [], reasons: [], probability: { calibrated: false, text: NO_PROB }, news: { verdict: 'none', items: [], note: 'Новостей для оценки нет.' }, quote: { price: null, at: null, fresh: false, note: 'нет котировки' }, plan: null, core: { verdict: an && an.verdict, strength: an && an.strength, version: an && an.core }, hz: an && an.hz, market: an && an.market, id: an && an.id };
  if (!an || !an.spec || !an.quality || an.quality.status === 'insufficient' || an.quality.status === 'unsupported') {
    out.reasons = (an && an.reasons) || ['Нет результата ядра']; return out;
  }
  const dir = an.dir || (an.scores && fin(an.scores.long) && fin(an.scores.short) ? (an.scores.long >= an.scores.short ? 'long' : 'short') : null);
  if (!dir || !an.plan) { out.reasons = an.reasons && an.reasons.length ? an.reasons : ['Направление не определено']; return out; }
  out.dir = dir; out.plan = an.plan;
  const sp = an.spec.roles, P = an.tfs[sp.primary], C = an.tfs[sp.confirm], price = fin(ctx.price) && ctx.price > 0 ? ctx.price : null;
  const fresh = price !== null && fin(ctx.quoteAt) && now - ctx.quoteAt <= TH.quoteAgeMs;
  out.quote = { price, at: fin(ctx.quoteAt) ? ctx.quoteAt : null, fresh, note: price === null ? 'нет котировки' : fresh ? 'котировка свежая' : 'котировка устарела или без времени: цену не считать текущей' };
  const atr = an.plan.atr, ref = price !== null ? price : an.plan.entry;
  const table = [lightRow('ema', an, dir, th), lightRow('macd', an, dir, th), lightRow('rsi', an, dir, th), adxRow(ctx.adx, dir, sp.primary), volumeRow(P.values.volRatio, sp.primary), structRow(ctx.struct, dir, sp.primary), levelsRow(ctx.levels, dir, ref, atr, sp.primary)];
  out.table = table;
  for (const r of table) out.counts[r.state]++;
  const avail = table.filter((r) => r.state !== 'na'), wAll = table.reduce((s, r) => s + r.weight, 0), wAv = avail.reduce((s, r) => s + r.weight, 0);
  out.coverage = Math.round((wAv / wAll) * 100);
  out.techScore = wAv ? Math.round((100 * avail.reduce((s, r) => s + r.weight * r.value, 0)) / wAv) : null;
  for (const r of avail) { const f = out.families[r.family] || (out.families[r.family] = { confirm: 0, total: 0 }); f.total++; if (r.state === 'confirm') f.confirm++; }
  const famOk = Object.values(out.families).filter((f) => f.confirm > 0).length;
  const news = ctx.news || { verdict: 'none', items: [] };
  out.news = { verdict: news.verdict || 'none', items: news.items || [], note: news.verdict === 'none' || !news.verdict ? 'Значимых новостей для оценки нет (отсутствие новостей не считается подтверждением).' : news.verdict === 'against' ? 'Новости против направления.' : news.verdict === 'confirm' ? 'Новости поддерживают направление.' : 'Новости нейтральны.' };
  const st = (id) => table.find((r) => r.id === id).state, tech = out.techScore || 0, newsBad = out.news.verdict === 'against';
  const confLights = C && C.lights[dir] ? Object.values(C.lights[dir]) : null, confRed = !confLights || confLights.includes('red');
  const gate = ctx.gate || null, verdictOk = new RegExp(`^(STRONG_)?${dir.toUpperCase()}$`).test(an.verdict || '');
  const c = (id, text, ok) => ({ id, text, ok: !!ok });
  const pot = [
    c('ema', 'EMA подтверждает направление', st('ema') === 'confirm'),
    c('macd', 'MACD подтверждает направление', st('macd') === 'confirm'),
    c('score', `Оценка технического подтверждения не ниже ${TH.potential}`, tech >= TH.potential && out.coverage >= TH.minCoverage),
    c('fam', 'Подтверждают минимум две независимые группы (тренд, объём, структура)', famOk >= 2),
    c('against', 'Против сигнала не больше одного индикатора', out.counts.against <= 1),
    c('confirm_tf', `Подтверждающий таймфрейм ${sp.confirm} без красных индикаторов`, !confRed),
    c('rr', `Прибыль к риску после комиссий не ниже ${an.plan.minRR}`, an.plan.rrNet >= an.plan.minRR),
    c('volume', 'Объём не противоречит сигналу', st('volume') !== 'against'),
    c('adx', 'ADX не противоречит направлению', st('adx') !== 'against'),
    c('news', 'Новости не противоречат направлению', !newsBad),
    c('quote', 'Котировка свежая', fresh),
  ];
  const top = [
    c('score_top', `Оценка технического подтверждения не ниже ${TH.top}`, tech >= TH.top),
    c('core', 'Ядро автоторговли даёт тот же вердикт (LONG/SHORT)', verdictOk),
    c('vol_top', `Объём подтверждает движение (не ниже ${TH.volTop}× от среднего)`, st('volume') === 'confirm'),
    c('struct_top', 'Структура цены подтверждает вход', st('structure') === 'confirm'),
    c('fam_top', 'Подтверждают все три группы (тренд, объём, структура)', famOk >= 3),
    c('gate', !gate ? 'Правила входа автоторговли не проверены (нет цены)' : gate.ok ? 'Правила входа автоторговли (entryGate) пройдены' : `Правила входа автоторговли: ${gate.text}`, gate && gate.ok),
  ];
  out.conditions = [...pot, ...top];
  const potOk = pot.every((x) => x.ok), topOk = potOk && top.every((x) => x.ok);
  const watchOk = tech >= TH.watch && out.coverage >= TH.minCoverage && out.counts.confirm >= 2;
  out.tier = topOk ? 'TOP' : potOk ? 'POTENTIAL' : watchOk ? 'WATCH' : 'REJECTED';
  out.label = TIER_LABEL[out.tier]; out.status = TIER_STATUS[out.tier];
  const next = out.tier === 'TOP' ? [] : out.tier === 'POTENTIAL' ? top : out.tier === 'WATCH' ? pot : [...pot];
  out.missing = next.filter((x) => !x.ok).map((x) => x.text);
  for (const r of table) { const t = `${r.name}: ${r.reason}`; if (r.state === 'confirm') out.positives.push(t); else if (r.state === 'against') out.negatives.push(t); }
  if (newsBad) out.negatives.push('Новости против направления'); else if (out.news.verdict === 'confirm') out.positives.push('Новости поддерживают направление');
  const dm = (id) => table.filter((r) => r.state === id).map((r) => r.name).join(', ') || 'нет';
  out.why = `Подтверждают: ${dm('confirm')}. Нейтральны: ${dm('neutral')}. Противоречат: ${dm('against')}.`;
  out.reasons = out.tier === 'REJECTED' ? [`Техническая оценка ${tech}/100, подтверждений ${out.counts.confirm}: условий для наблюдения нет.`] : [out.why];
  out.risks = [...out.negatives, 'Ликвидность и спред не проверяются: данных о стакане нет.', ...(out.coverage < 100 ? [`Оценка построена по ${out.coverage}% индикаторов: часть данных недоступна.`] : []), ...(fresh ? [] : ['Котировка не подтверждена как свежая.'])];
  const d = dir === 'short' ? -1 : 1, e = an.plan.entry;
  out.entryZone = { from: e - TH.chaseAtr * atr, to: e + TH.chaseAtr * atr, maxChaseAtr: TH.chaseAtr };
  out.targets = [{ label: 'T1 (1R)', price: e + d * an.plan.stopK * atr }, { label: 'T2 (тейк плана)', price: an.plan.tp }];
  // Отпечаток состояния для защиты от повторов: меняется только при реальном изменении уровня, направления, оценки (шаг 5), набора состояний индикаторов или новостей.
  out.fingerprint = [out.tier, dir, Math.round(tech / 5) * 5, table.map((r) => r.state[0]).join(''), out.news.verdict, gate && gate.ok ? 'g1' : 'g0'].join('|');
  return out;
}
