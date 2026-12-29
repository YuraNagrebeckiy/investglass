// Отбор лучших идей для Telegram: чистые функции без сети и браузера. Идея берётся из результата «Общего анализа» (corescan.js) без отдельного пересчёта.
// Показываются не вероятность, а оценка 0–100 по правилам входа (score100.js) и история этого же актива на таких сигналах (backtest.js, малая выборка). Результаты прежнего сканера без score100 считаются по старой формуле.
// Идея с нереальным планом (цель ниже нуля, ATR десятки процентов за свечу, стоп не с той стороны) не отбирается: plansane.js.
// Повтор одной и той же идеи: после паузы она уходит снова только если цена входа сместилась не меньше чем на 0,5 ATR (shouldSend, planMoved); метка платформы PC или Web добавляется в заголовок карточки (platform.js).
import { NAMES as SC_NAMES, MAX as SC_MAX } from './score100.js';
import { planProblem } from './plansane.js';
import { platformLabel } from '../platform.js';

export const IDEA_DEFAULTS = { on: false, topOnly: false, minScore: 75, max: 3, cooldownH: 6, hz: { short: false, mid: true, long: true } };
export const TOP_MULT = 1.5;
export const TOP_SCORE = 90;
export const MOVE_ATR = 0.5;
export const HZ_NAME = { short: 'краткосрок', mid: 'среднесрок', long: 'долгосрок' };
export const MARKET_NAME = { crypto: 'Крипта', stock: 'Акция', fund: 'Фонд', metal: 'Металл', fx: 'Валюта' };
const fin = Number.isFinite, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const LIGHT = { green: 'зелёный', yellow: 'жёлтый', red: 'красный' };
export const nf = (x, d = 2) => (fin(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
export const px = (x) => (fin(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
// Хештег по тикеру для поиска истории в Telegram: без суффикса -USDT, только буквы, цифры и подчёркивание.
export const tagOf = (id) => String(id || '').replace(/-USDT$/i, '').replace(/[^\p{L}\p{N}_]/gu, '_');

export function histSummary(bt) {
  if (!bt || !bt.n) return { n: 0, wins: 0, winRate: null, avgR: null, small: true };
  return { n: bt.n, wins: bt.wins, winRate: bt.winRate, avgR: bt.avgR, small: bt.n < 10 };
}

// Оценка 0–100. Результат нового сканера (r.score100) уже включает ADX, объём, структуру, уровни, прибыль к риску и точку входа; новости добавляют пять баллов, если подтверждают (против: идея не отбирается).
// Результат прежнего сканера считается по старой формуле из шести блоков. news: confirm | against | neutral | none (нет новостей это не подтверждение).
export function score(r, hist, news) {
  if (fin(r.score100)) {
    const total = clamp(Math.round(r.score100 + (news === 'confirm' ? 5 : 0)), 0, 100), v2 = { ...(r.scoreParts || {}) };
    v2.news = news === 'confirm' ? 10 : 5;
    return { total, parts: null, v2, penalties: r.scorePenalties || [] };
  }
  const s = r.structure, parts = {
    agree: clamp(r.consensus, 0, 1) * 30,
    rr: clamp(r.rr / 4, 0, 1) * 20,
    volume: fin(r.volRatio) ? clamp(r.volRatio / 2, 0, 1) * 10 : 5,
    structure: s && s.ok !== null && s.ok !== undefined ? (s.quality === 'pullback' ? 15 : 9) : 5,
    history: hist && hist.n >= 10 ? clamp(hist.winRate, 0, 1) * 15 : hist && hist.n > 0 ? 5 : 3,
    news: news === 'confirm' ? 10 : news === 'against' ? 0 : 5,
  };
  const total = Math.round(Object.values(parts).reduce((a, b) => a + b, 0));
  return { total, parts };
}

// Уровень идеи: null (новости против), good или top. Для нового сканера top это оценка не ниже 90 («очень хороший»), для прежнего жёсткие критерии.
export function tier(r, hist, news) {
  if (news === 'against') return null;
  if (fin(r.score100)) return r.score100 + (news === 'confirm' ? 5 : 0) >= TOP_SCORE ? 'top' : 'good';
  const top = r.consensus >= 0.8 && fin(r.volRatio) && r.volRatio >= 1 && r.rr >= 2 && !!r.structure && r.structure.quality === 'pullback'
    && !!hist && hist.n >= 10 && hist.winRate >= 0.55 && hist.avgR > 0;
  return top ? 'top' : 'good';
}
export const keyOf = (r, hz) => `${r.market}:${r.id}:${r.dir}:${hz}`;
export const ratingOf = (sc, t) => sc * (t === 'top' ? TOP_MULT : 1);

// items: [{ r, hz, hist, news }] -> лучшие идеи по рейтингу с учётом настроек.
export function pick(items, cfg = IDEA_DEFAULTS) {
  const out = [];
  for (const { r, hz, hist, news } of items) {
    if (planProblem({ dir: r.dir, price: r.price, stop: r.stop, tp: r.tp, atr: r.atr, tf: r.mainTf })) continue;
    const t = tier(r, hist, news);
    if (!t || (cfg.topOnly && t !== 'top')) continue;
    const sc = score(r, hist, news);
    if (sc.total < cfg.minScore) continue;
    out.push({ key: keyOf(r, hz), r, hz, hist, news, tier: t, score: sc.total, parts: sc.parts, v2: sc.v2 || null, penalties: sc.penalties || [], rating: Math.round(ratingOf(sc.total, t) * 10) / 10 });
  }
  return out.sort((a, b) => b.rating - a.rating).slice(0, cfg.max > 0 ? cfg.max : 3);
}
// Сдвинулся ли вход с прошлой отправки: цена входа ушла не меньше чем на 0,5 ATR. Старые записи без цены входа считаются сдвинувшимися (прежнее поведение).
export function planMoved(prev, idea) {
  const e = +prev.entry, a = +(prev.atr > 0 ? prev.atr : idea.r.atr), p = +idea.r.price;
  if (!fin(e) || !(a > 0) || !fin(p)) return true;
  return Math.abs(p - e) >= MOVE_ATR * a;
}
// Повторная отправка: новая идея, повышение до топа, либо прошла пауза и вход заметно сдвинулся. Та же идея с тем же планом повторно не уходит.
export function shouldSend(prev, idea, now, cooldownH) {
  if (!prev || prev.stale) return true;
  if (prev.tier === 'good' && idea.tier === 'top') return true;
  if (now - prev.at < cooldownH * 3600e3) return false;
  return planMoved(prev, idea);
}
// Отправленные идеи горизонта, которых нет в свежем просмотре: их карточки помечаются устаревшими.
export function staleKeys(sent, alive, hz, now, maxAgeH = 48) {
  return Object.entries(sent).filter(([k, v]) => v.hz === hz && !v.stale && !alive.has(k) && now - v.at < maxAgeH * 3600e3).map(([k]) => k);
}
export const amountsFor = (market) => (market === 'crypto' ? [100, 500, 1000] : [10000, 50000, 100000]);
export const currencyOf = (market) => (market === 'crypto' ? 'USDT' : '₽');
// Расчётный сценарий на сумму входа: прибыль у тейка и убыток у стопа с комиссиями за вход и выход, без плеча и проскальзывания.
export function calc(r, amounts = amountsFor(r.market)) {
  const fee = fin(r.fee) ? r.fee : 0.001;
  return amounts.map((a) => {
    const fees = 2 * fee * a, gain = (a * Math.abs(r.tp - r.price)) / r.price - fees, loss = (a * Math.abs(r.price - r.stop)) / r.price + fees;
    return { amount: a, profit: gain, loss, profitPct: (gain / a) * 100, lossPct: (loss / a) * 100, fees };
  });
}
const sgn = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), 2);

export function card(idea, extra = {}) {
  const { r, hz, hist, tier: t, score: sc, parts, rating } = idea, side = r.dir === 'long' ? 'Long' : 'Short', cur = currencyOf(r.market), plat = platformLabel();
  const when = new Date(extra.now || Date.now()).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const head = `${t === 'top' ? '🏆 ТОП' : '🟢 Идея'}${extra.place ? ' #' + extra.place : ''} · ${r.name} (#${tagOf(r.id)}) · ${side} · ${MARKET_NAME[r.market] || r.market} · ${HZ_NAME[hz]}${plat ? ' · ' + plat : ''}`;
  const histLine = hist && hist.n ? `История этого актива на таких сигналах: ${hist.wins} из ${hist.n} прибыльных (${nf(hist.winRate * 100, 0)} %), средний результат ${sgn(hist.avgR)}R${hist.small ? ', выборка малая' : ''}.` : 'История этого актива: сигналов для оценки недостаточно.';
  const caption = [head, `Оценка качества ${sc}/100${t === 'top' ? ` × ${TOP_MULT} = рейтинг ${nf(rating, 1)}` : ''} (это не вероятность)`, `Вход ${px(r.price)} · Стоп ${px(r.stop)} · Тейк ${px(r.tp)} · R:R ${nf(r.rr, 2)}`, histLine, 'Виртуальный расчёт, не рекомендация.'].join('\n').slice(0, 1000);
  const rows = Object.entries(r.detail || {}).map(([tf, l]) => `${tf}: EMA ${LIGHT[l.ema] || '—'}, MACD ${LIGHT[l.macd] || '—'}, RSI ${nf(l.rsiValue, 0)} (${LIGHT[l.rsi] || '—'})`);
  const s = r.structure, last = s && s.last ? `${s.last.type === 'CHOCH' ? 'CHoCH' : 'BOS'} ${s.last.dir === 1 ? 'вверх' : 'вниз'}` : null;
  const news = extra.news || [], late = r.atr > 0 ? (r.dir === 'long' ? r.price + 0.5 * r.atr : r.price - 0.5 * r.atr) : null;
  const money = calc(r).map((x) => `${nf(x.amount, 0)} ${cur}: прибыль ${sgn(x.profit)} (${sgn(x.profitPct)} %), убыток −${nf(x.loss, 2)} (−${nf(x.lossPct, 2)} %)`);
  const blocks = parts
    ? `Вклад блоков (из 100): согласие ${nf(parts.agree, 0)}/30, прибыль к риску ${nf(parts.rr, 0)}/20, объём ${nf(parts.volume, 0)}/10, структура ${nf(parts.structure, 0)}/15, история ${nf(parts.history, 0)}/15, новости ${nf(parts.news, 0)}/10.`
    : `Оценка по правилам входа (из 100): ${Object.entries(idea.v2 || {}).map(([k, v]) => `${SC_NAMES[k] || k} ${nf(v, 1)}/${SC_MAX[k] || '—'}`).join(', ')}${(idea.penalties || []).length ? '; минусы: ' + idea.penalties.map((p) => `${p.text} ${p.points}`).join(', ') : ''}.`;
  const text = [
    head, `Обновлено ${when}`, '',
    blocks, '',
    'Индикаторы:', ...rows, `Объём: ${fin(r.volRatio) ? nf(r.volRatio, 2) + '× от среднего' : 'в данных нет'}. ATR ${nf(r.atrPct, 2)} % за свечу ${r.mainTf}.`,
    s && s.ok !== null && s.ok !== undefined ? `Структура: ${last ? 'последний пробой ' + last : 'пробоев нет'}${s.support != null ? `; опорный свинг ${px(s.support)}` : ''}; ${s.quality === 'pullback' ? 'вход на откате у свежей зоны' : 'вход по тренду'}.` : 'Структура: не проверялась.',
    histLine, '',
    news.length ? 'Новости (оценка тона заголовков моделью, не прогноз цены):' : `Новости: ${idea.news === 'none' ? 'оценки нет (отсутствие новостей не считается подтверждением).' : 'нейтральный фон.'}`, ...news.slice(0, 3), '',
    'Торговый план:', `Вход ${px(r.price)} · Стоп ${px(r.stop)} · Тейк ${px(r.tp)} (R:R ${nf(r.rr, 2)} после комиссий)`,
    late != null ? `Входить поздно, если цена ушла дальше ${px(late)} (0,5 ATR от входа).` : '', `Идея отменяется, если цена закрепится за стопом ${px(r.stop)} или условия отбора перестанут выполняться.`, '',
    `Расчёт на сумму входа (комиссия ${nf((r.fee || 0.001) * 100, 3)} % за сторону, без плеча):`, ...money, '',
    'Это расчётный сценарий, а не обещание дохода. Оценка 0–100 внутренний балл, не вероятность. Решение о сделке за вами.',
  ].filter((x) => x !== null && x !== undefined).join('\n').slice(0, 3900);
  return { caption, text };
}
