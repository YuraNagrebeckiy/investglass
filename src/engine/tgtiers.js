// Сообщения Telegram для трёх уровней отбора: короткая подпись к графику с главным (вход, стоп, цель, сумма, комиссия, прибыль и убыток, срок) и второй текст с индикаторами и новостями.
// Чистые функции без сети. Цена показывается только с временем котировки; вероятность не называется; отсутствие новостей не считается подтверждением.
// Оценка 0–100 и причины отказа берутся из tierscale.js (res.score100, res.refuse); для результатов без шкалы остаётся прежняя строка с техническим баллом.
// Метка платформы PC или Web (platform.js) добавляется в первую строку каждого сообщения, если она задана.
import { TIER_STATUS, NO_PROB, classify } from './tiers.js';
import { px, nf, HZ_NAME, MARKET_NAME } from './ideas.js';
import { feeFor, midAmount, position, timeRange } from './tgcalc.js';
import { NAMES as SCORE_NAMES, MAX as SCORE_MAX } from './score100.js';
import { platformLabel } from '../platform.js';

const MSK = 'Europe/Moscow', CAP = 1000, LIMIT = 3900;
const plat = () => { const p = platformLabel(); return p ? ' · ' + p : ''; };
export const fmtT = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toLocaleString('ru-RU', { timeZone: MSK, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') + ' МСК' : '—');
const ICON = { confirm: '✅', neutral: '➖', against: '⛔', na: '❔' };
const HEAD = { WATCH: '👁 WATCH · НАБЛЮДЕНИЕ', POTENTIAL: '🟡 POTENTIAL · СИЛЬНАЯ ВОЗМОЖНОСТЬ', TOP: '🏆 TOP SIGNAL' };
const TIERS_RU = { WATCH: 'WATCH', POTENTIAL: 'POTENTIAL', TOP: 'TOP SIGNAL', REJECTED: 'ОТКЛОНЁН' };
const dirName = (d) => (d === 'long' ? 'LONG' : d === 'short' ? 'SHORT' : 'НЕ ОПРЕДЕЛЕНО');
const ccyOf = (market) => (market === 'crypto' ? 'USDT' : '₽');
const sgn = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), 0);
const tagOf = (id) => String(id || '').replace(/-USDT$/i, '').replace(/[^\p{L}\p{N}_]/gu, '_');
const titled = (name, id) => `${name} (#${tagOf(id)})`;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export const REASON_RU = {
  no_funds: 'недостаточно средств на выделенном счёте', cash_below_min: 'свободных денег меньше минимальной суммы входа', no_budget: 'недостаточно бюджета под допустимый риск сделки',
  size_below_min: 'размер по риску меньше минимальной суммы входа', bad_limits: 'ограничения суммы входа заданы неверно', max_open: 'достигнут лимит открытых позиций',
  chased: 'цена ушла от зоны входа дальше допустимого', entry_red: 'не пройдена дополнительная проверка: на таймфрейме уточнения входа есть красный индикатор',
  not_strong: 'включён режим «только сильные сигналы», а сигнал обычный', weak: 'сила сигнала ниже порога автоторговли', stale: 'расчёт устарел, нужен свежий пересчёт',
  no_price: 'нет текущей цены', no_atr: 'ATR недоступен', long_disabled: 'Long выключен в настройках автоторговли', short_disabled: 'Short выключен в настройках автоторговли',
  bad_quality: 'данных недостаточно для проверки', no_data: 'техническая ошибка: свечи не загрузились', no_plan: 'не рассчитан план сделки (стоп и тейк)', no_signal: 'ядро автоторговли не подтвердило сигнал',
  stopped: 'торговля остановлена: автоторговля выключена', class_off: 'автоторговля по этому рынку не включена в настройках',
  adx_flat: 'ADX ниже 20: выраженного тренда нет', adx_against: 'ADX 25 и выше против направления сделки', news_against: 'новости против направления сделки', low_score: 'оценка ниже порога 75',
  structure: 'структура рынка не подтверждает вход', level: 'встречный уровень ближе 1,5 ATR', confirm_red: 'красный индикатор на подтверждающем таймфрейме', volume: 'объём ниже 0,5 от среднего', rr: 'прибыль к риску после комиссий ниже минимума',
};
export const reasonText = (code, text) => REASON_RU[code] || text || code;

// Расчёт под сообщение: сумма идеи, тариф, позиция, срок. a — настройки автоторговли по рынку (min, max, budget), fees — config/fees.json, lot — бумаг в лоте.
export function buildCalc(res, a, fees, lot = 1, tf = null) {
  const fee = feeFor(res.market === 'crypto' ? 'crypto' : 'stock', fees), amount = midAmount(a), p = res.plan;
  if (!p || !amount) return { fee, amount, pos: null, time: null, why: !p ? 'план сделки не рассчитан' : 'в настройках автоторговли не задана сумма входа' };
  const pos = position({ dir: res.dir, entry: p.entry, stop: p.stop, tp: p.tp, amount: amount.amount, rate: fee.rate, lot, frac: res.market === 'crypto' });
  return { fee, amount, pos, time: timeRange({ entry: p.entry, tp: p.tp, atr: p.atr, tf }), why: null };
}

const quoteLine = (res, now) => {
  const q = res.quote || {};
  if (!(q.price > 0)) return 'Котировка недоступна, цена не подставляется';
  return `Цена ${px(q.price)} ${ccyOf(res.market)} · котировка ${fmtT(q.at)} · ${q.fresh ? 'актуальна' : 'НЕ АКТУАЛЬНА, текущей не считать'}`;
};
function calcLines(res, calc) {
  const c = ccyOf(res.market), p = res.plan;
  if (!p) return ['План сделки не рассчитан: вход, стоп и цель не показываются.'];
  const L = [`Вход ${px(p.entry)} · стоп ${px(p.stop)} · цель ${px(p.tp)} (прибыль к риску ${nf(p.rrNet, 2)} после комиссий)`];
  if (!calc || !calc.amount) return [...L, `Сумма: ${calc && calc.why ? calc.why : 'не задана'}.`];
  const q = calc.pos;
  if (!q || !q.fits) return [...L, `Сумма ${nf(calc.amount.amount, 0)} ${c} (${calc.amount.from}): ${q ? q.why : 'расчёт недоступен'}.`];
  L.push(`Сумма ${nf(calc.amount.amount, 0)} ${c} (${calc.amount.from}): ${nf(q.qty, res.market === 'crypto' ? 6 : 0)} ${res.market === 'crypto' ? 'монет' : 'шт.'} на ${nf(q.notional, 2)} ${c}`);
  L.push(`Комиссия, ${calc.fee.label}: ${nf(calc.fee.rate * 100, 2)} % на сторону, около ${nf(q.win.fee, q.win.fee < 10 ? 2 : 0)} ${c} за круг${calc.fee.verify ? ' (ставка не подтверждена договором)' : ''}`);
  L.push(`Прибыль по цели: ${sgn(q.win.net)} ${c} (${q.win.pct > 0 ? '+' : ''}${nf(q.win.pct, 1)} %)`);
  L.push(`Убыток по стопу: ${sgn(q.loss.net)} ${c} (${q.loss.pct < 0 ? '−' : ''}${nf(Math.abs(q.loss.pct), 1)} %)`);
  if (calc.time) L.push(`Срок: ${calc.time.text}`);
  return L;
}

// Новости: три группы, только проверенные источники; пустая группа так и подписывается.
export function newsLines(news) {
  if (news && news.unavailable) return ['Новости: лента недоступна, заголовки не проверены.'];
  if (!news || !news.known) return ['Новости: отрасль и связи для этого актива не заданы, поиск ведётся только по названию.'].concat(news && news.own && news.own.length ? news.own.map(line) : ['• по активу заголовков нет']);
  const L = [`Отрасль: ${news.sectorName}${news.factors ? `. Что влияет: ${news.factors}` : ''}`];
  const grp = (title, arr, empty) => { L.push(title); if (arr.length) arr.forEach((x) => L.push(line(x))); else L.push(`• ${empty}`); };
  grp('Новости про актив:', news.own, 'заголовков про актив нет');
  grp('Про отрасль:', news.sector, 'заголовков про отрасль нет');
  if (news.linkedIds && news.linkedIds.length) grp(`Связанные активы (${news.linkedIds.join(', ')}):`, news.linked.map((x) => ({ ...x, t: `${x.about}: ${x.t}` })), 'заголовков про связанные активы нет');
  return L;
}
function line(x) { return `• «${cut(x.t, 140)}» — ${x.host}, ${x.d ? fmtT(x.d * 1000) : 'время не указано'}`; }

const tfLine = (meta) => (meta.roles ? `${meta.roles.primary} основной, ${meta.roles.confirm} подтверждение, ${meta.roles.entry} вход` : '—');
const cnt = (res) => `${res.counts.confirm} за · ${res.counts.neutral} нейтрально · ${res.counts.against} против${res.counts.na ? ` · ${res.counts.na} нет данных` : ''}`;
const TRANSITION = { enter: 'Новый в списке', up: '⬆ Повышен', down: '⬇ Понижен', update: '🔄 Обновление' };
const scoreParts = (res) => Object.entries(res.scoreParts || {}).map(([k, v]) => `${SCORE_NAMES[k] || k} ${nf(v, 1)}/${SCORE_MAX[k] || '—'}`).join(', ');
const penaltyText = (res) => (res.scorePenalties || []).map((p) => `${p.text} ${p.points}`).join(', ');

// Короткая подпись (до 1000 знаков): главное для решения.
function captionOf(n, res, meta, now) {
  const name = meta.name || res.id, ex = meta.exchange || (res.market === 'crypto' ? 'OKX' : 'Мосбиржа');
  const hasScore = res.score100 != null;
  const L = [`${HEAD[n.tier]}${n.kind !== 'enter' ? ` · ${TRANSITION[n.kind]}${n.from && n.kind !== 'update' ? `: ${TIERS_RU[n.from]} → ${TIERS_RU[n.tier]}` : ''}` : ''}${plat()}`,
    `${titled(name, res.id)} · ${dirName(res.dir)} · ${HZ_NAME[res.hz] || res.hz}`, `${ex} · ${quoteLine(res, now)}`, '', ...calcLines(res, meta.calc), '',
    hasScore ? `Оценка ${res.score100} из 100 (${res.scoreLabel}) · индикаторы: ${cnt(res)}. Это внутренний балл, а не вероятность. ${NO_PROB}.` : `Индикаторы: ${cnt(res)} · балл ${res.techScore}/100 по ${res.coverage} % данных. ${NO_PROB}.`];
  if (hasScore && res.scorePenalties && res.scorePenalties.length) L.push(`Минусы: ${penaltyText(res)}`);
  if (res.negatives && res.negatives.length) L.push(`Против: ${res.negatives.slice(0, 2).join('; ')}`);
  if (res.missing && res.missing.length) L.push(`${n.tier === 'WATCH' ? 'До POTENTIAL' : 'До TOP'}: ${res.missing.slice(0, 2).join('; ')}`);
  L.push(`Статус: ${TIER_STATUS[n.tier]}`);
  return cut(L.join('\n'), CAP);
}
function detailsOf(n, res, meta, now) {
  const hasScore = res.score100 != null;
  const L = [`${titled(meta.name || res.id, res.id)} · ${MARKET_NAME[res.market] || res.market} · ${dirName(res.dir)} · ${HZ_NAME[res.hz] || res.hz}${plat()}`, `Сформировано ${fmtT(n.at)}${n.reason ? ` · ${n.reason}` : ''}`, `Таймфреймы: ${tfLine(meta)}`, '', 'Индикаторы:',
    ...res.table.map((r) => `${ICON[r.state]} ${r.name}${hasScore ? '' : ` (${r.weight} %)`} — ${r.reason}`), ''];
  if (hasScore && res.scoreParts) L.push(`Оценка ${res.score100} из 100 (${res.scoreLabel}): ${scoreParts(res)}${penaltyText(res) ? '; минусы: ' + penaltyText(res) : ''}.`, '');
  if (n.tier === 'WATCH') L.push(`Причина попадания: ${res.why}`);
  if (n.tier === 'POTENTIAL') L.push('Положительные факторы:', ...(res.positives.length ? res.positives.map((m) => `+ ${m}`) : ['нет']), 'Отрицательные факторы:', ...(res.negatives.length ? res.negatives.map((m) => `− ${m}`) : [hasScore && res.scoreLacks ? `отказов нет, но до TOP не хватает: ${res.scoreLacks}` : 'отказов нет']));
  if (n.tier === 'TOP') L.push(hasScore ? `Причина высшего уровня: вердикт ядра ${res.core.verdict}, отказов нет, оценка ${res.score100} не ниже 75, правила входа автоторговли пройдены.` : `Причина высшего уровня: выполнены все ${res.conditions.length} проверок (тренд, объём и структура подтверждают, вердикт ядра ${res.core.verdict}, правила входа автоторговли пройдены).`, 'Основные риски:', ...res.risks.map((m) => `• ${m}`));
  if (n.tier !== 'TOP' && res.missing.length) L.push('', 'Чего не хватает:', ...res.missing.map((m) => `• ${m}`));
  L.push('', ...newsLines(meta.news), '', 'Не гарантия прибыли. TOP SIGNAL не обходит ограничения автоторговли. Виртуальный расчёт; размер позиции в итоге определяет автоторговля.');
  return cut(L.join('\n'), LIMIT);
}

// n: уведомление tierstate; возвращает { caption, details? }. Для отмены и исключения только короткий текст.
export function format(n, res, meta = {}) {
  const now = Number.isFinite(meta.now) ? meta.now : Date.now(), kid = (n.key || '').split(':')[1] || '', name = titled(meta.name || kid, kid);
  if (n.kind === 'cancel') return { caption: `❌ СИГНАЛ ОТМЕНЁН · ${name} · ${TIERS_RU[n.from] || ''}${meta.prevDir ? ' ' + dirName(meta.prevDir) : ''}${plat()}\nПричина: ${n.reason}\nУсловия входа по прежнему направлению потеряны. ${fmtT(n.at)}` };
  if (n.kind === 'dropped') return { caption: `⚪ АКТИВ ИСКЛЮЧЁН ИЗ НАБЛЮДЕНИЯ · ${name} (${TIERS_RU[n.from]} → ОТКЛОНЁН)${plat()}\nПричина: ${n.reason || 'условия отбора больше не выполняются'}\nУсловия входа потеряны. ${fmtT(n.at)}` };
  if (!res || !HEAD[n.tier]) return { caption: `${name}: ${TRANSITION[n.kind] || n.kind} → ${TIERS_RU[n.tier] || n.tier}${plat()}` };
  return { caption: captionOf(n, res, meta, now), details: detailsOf(n, res, meta, now) };
}

export function notBought(name, dir, code, text, at, id = '') {
  return `⚠ TOP SIGNAL НЕ КУПЛЕН · ${id ? titled(name, id) : name} ${dirName(dir)}${plat()}\nПричина: ${reasonText(code, text)}\nТорговый исполнитель применил свои ограничения; сигнал остаётся в списке. ${fmtT(at)}`;
}

// Тестовые примеры: вымышленные данные, настоящие функции отбора и форматирования. Графика у примеров нет: график рисуется только по реальным свечам.
const L3 = (e, m, r) => ({ ema: e, macd: m, rsi: r });
function demoAn({ P, C, verdict, vol }) {
  return { core: 'core-1', market: 'stock', id: 'DEMO', hz: 'long', calcAt: 0, verdict, dir: 'short', strength: 85, quality: { status: 'ok', reasons: [] }, signature: 's',
    spec: { roles: { primary: '1d', confirm: '1w', entry: '1M' }, ema: [20, 50, 200], stopK: 2, tpK: 4, minRR: 1.5 }, scores: { long: -0.9, short: 0.9 },
    tfs: { '1d': { role: 'primary', values: { price: 100, atr: 2, volRatio: vol, rsi: 42, macdHist: -1 }, lights: { short: P, long: L3('red', 'red', 'red') } }, '1w': { role: 'confirm', values: {}, lights: { short: C, long: L3('red', 'red', 'red') } } },
    plan: { dir: 'short', entry: 100, stop: 104, tp: 92, atr: 2, stopK: 2, tpK: 4, rrNet: 1.9, minRR: 1.5 }, reasons: ['r'] };
}
export function examples(now = Date.now(), fees = null, a = { min: 10000, max: 50000 }) {
  const g = (o = {}) => ({ now, price: 100, quoteAt: now - 60e3, adx: { adx: 31, pdi: 12, mdi: 30 }, struct: { ok: true, reasons: [], last: { type: 'BOS', dir: -1 }, quality: 'pullback' }, levels: { supports: [{ p: 95, n: 3 }], resistances: [{ p: 108, n: 2 }] },
    news: { verdict: 'neutral', items: [] }, gate: { ok: true }, ...o });
  const news = { known: true, sectorName: 'Демо-отрасль', factors: 'вымышленные данные для примера', own: [{ t: 'Пример заголовка про актив (вымышленный)', u: 'https://example.com/1', d: Math.floor(now / 1000) - 5400, host: 'example.com' }], sector: [], linked: [], linkedIds: ['DEMO2'] };
  const set = [
    ['WATCH', classify(demoAn({ P: L3('green', 'yellow', 'yellow'), C: L3('yellow', 'yellow', 'yellow'), verdict: 'WAIT', vol: 1.1 }), g({ adx: { adx: 15, pdi: 20, mdi: 18 }, struct: { ok: true, reasons: [], last: null }, gate: null }))],
    ['POTENTIAL', classify(demoAn({ P: L3('green', 'green', 'green'), C: L3('green', 'green', 'green'), verdict: 'WAIT', vol: 0.8 }), g({ struct: { ok: true, reasons: [], last: null } }))],
    ['TOP', classify(demoAn({ P: L3('green', 'green', 'green'), C: L3('green', 'green', 'green'), verdict: 'STRONG_SHORT', vol: 1.3 }), g())],
  ];
  return set.map(([want, res]) => {
    const meta = { name: 'Демо-актив', exchange: 'Мосбиржа', roles: { primary: '1d', confirm: '1w', entry: '1M' }, now, news, calc: buildCalc(res, a, fees, 1, '1d') };
    const m = format({ kind: 'enter', key: 'stock:DEMO:short:long', tier: res.tier, from: null, at: now, reason: '' }, res, meta);
    return { want, tier: res.tier, res, meta, caption: '🧪 ТЕСТОВЫЙ ПРИМЕР (данные вымышленные, сделки нет)\n' + m.caption, details: m.details };
  });
}
