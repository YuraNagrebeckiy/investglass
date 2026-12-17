// Сообщения Telegram для трёх уровней отбора (этап 3): чистые функции без сети. Текст строится из результата classify() (tiers.js) и данных актива, которые передаёт вызывающий код.
// Соблюдены правила: цена показывается только с временем котировки и пометкой свежести (старая цена не выдаётся за текущую), вероятность не называется («Вероятность не откалибрована»),
// отсутствие новостей не считается подтверждением, источник новости берётся из ссылки, время из ленты.
import { TIER_STATUS, NO_PROB, classify } from './tiers.js';
import { px, nf, HZ_NAME, MARKET_NAME } from './ideas.js';

const MSK = 'Europe/Moscow', LIMIT = 3900;
export const fmtT = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toLocaleString('ru-RU', { timeZone: MSK, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '') + ' МСК' : '—');
const ICON = { confirm: '✅', neutral: '➖', against: '⛔', na: '❔' };
const HEAD = { WATCH: '👁 WATCH · НАБЛЮДЕНИЕ', POTENTIAL: '🟡 POTENTIAL · СИЛЬНАЯ ВОЗМОЖНОСТЬ', TOP: '🏆 TOP SIGNAL' };
const TIERS_RU = { WATCH: 'WATCH', POTENTIAL: 'POTENTIAL', TOP: 'TOP SIGNAL', REJECTED: 'ОТКЛОНЁН' };
const dirName = (d) => (d === 'long' ? 'LONG' : d === 'short' ? 'SHORT' : 'НЕ ОПРЕДЕЛЕНО');
const sgn = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'источник не указан'; } };
const REL = { asset: 'про актив', sector: 'про отрасль', macro: 'про рынок' };

export const REASON_RU = {
  no_funds: 'недостаточно средств на выделенном счёте', cash_below_min: 'свободных денег меньше минимальной суммы входа', no_budget: 'недостаточно бюджета под допустимый риск сделки',
  size_below_min: 'размер по риску меньше минимальной суммы входа', bad_limits: 'ограничения суммы входа заданы неверно', max_open: 'достигнут лимит открытых позиций',
  chased: 'цена ушла от зоны входа дальше допустимого', entry_red: 'не пройдена дополнительная проверка: на таймфрейме уточнения входа есть красный индикатор',
  not_strong: 'включён режим «только сильные сигналы», а сигнал обычный', weak: 'сила сигнала ниже порога автоторговли', stale: 'расчёт устарел, нужен свежий пересчёт',
  no_price: 'нет текущей цены', no_atr: 'ATR недоступен', long_disabled: 'Long выключен в настройках автоторговли', short_disabled: 'Short выключен в настройках автоторговли',
  bad_quality: 'данных недостаточно для проверки', no_data: 'техническая ошибка: свечи не загрузились', no_plan: 'не рассчитан план сделки (стоп и тейк)', no_signal: 'ядро автоторговли не подтвердило сигнал',
  stopped: 'торговля остановлена: автоторговля выключена', class_off: 'автоторговля по этому рынку не включена в настройках',
};
export const reasonText = (code, text) => REASON_RU[code] || text || code;

// Допустимый размер позиции по риску от выделенной суммы (ориентировочно: фактический размер определяет автоторговля).
export function sizeFor({ budget, riskPct, entry, stop, min = 0, max = 0, fee = 0.001 }) {
  if (!(budget > 0) || !(riskPct > 0) || !(entry > 0) || !(stop > 0) || entry === stop) return null;
  const riskAmt = (budget * riskPct) / 100, unit = Math.abs(entry - stop) + 2 * fee * entry;
  let notional = (riskAmt / unit) * entry, capped = false;
  if (max > 0 && notional > max) { notional = max; capped = true; }
  if (notional > budget) { notional = budget; capped = true; }
  return { riskAmt, notional, qty: notional / entry, capped, belowMin: min > 0 && notional < min, pctOfBudget: (notional / budget) * 100 };
}

function newsBlock(res, now) {
  const items = (res.news && res.news.items) || [];
  const head = `Новости (оценка тона заголовков моделью, не прогноз цены): ${(res.news && res.news.note) || 'оценки нет'}`;
  if (!items.length) return [head];
  return [head, ...items.slice(0, 3).map((x) => {
    const age = x.d ? (now - x.d * 1000) / 3600e3 : null, old = age != null && age > 48;
    return `${x.s > 0 ? '▲' : x.s < 0 ? '▼' : '●'} ${sgn(x.s)} «${x.t}» — ${host(x.u)}, ${x.d ? fmtT(x.d * 1000) : 'время не указано'}${old ? ' (старше 48 ч, не новая)' : ''}${REL[x.rel] ? `, ${REL[x.rel]}` : ''}${x.w ? `: ${x.w}` : ''}`;
  })];
}
const quoteLine = (res, now) => {
  const q = res.quote || {};
  if (!(q.price > 0)) return 'Котировка: недоступна (цена не подставляется)';
  return `Цена: ${px(q.price)} · котировка ${fmtT(q.at)} · ${q.fresh ? 'актуальна' : 'НЕ АКТУАЛЬНА, текущей не считать'}`;
};
const tableLines = (res) => res.table.map((r) => `${ICON[r.state]} ${r.name} (${r.weight}%) — ${r.reason}`);
const tfLine = (meta) => (meta.roles ? `${meta.roles.primary} (основной), ${meta.roles.confirm} (подтверждение), ${meta.roles.entry} (уточнение входа)` : '—');
const cnt = (res) => `подтверждают ${res.counts.confirm} · нейтральны ${res.counts.neutral} · противоречат ${res.counts.against}${res.counts.na ? ` · нет данных ${res.counts.na}` : ''}`;
const plan = (res, size) => {
  const p = res.plan, z = res.entryZone, t = res.targets || [];
  const out = [`Зона входа: ${px(z.from)} – ${px(z.to)} (расчётный вход ${px(p.entry)})`, `Стоп-лосс: ${px(p.stop)}`, ...t.map((x) => `Цель ${x.label}: ${px(x.price)}`), `Прибыль к риску после комиссий: ${nf(p.rrNet, 2)}`];
  if (size) out.push(`Допустимый размер позиции по выделенной сумме: ${nf(size.notional, 2)} (${nf(size.pctOfBudget, 0)}% суммы, риск ${nf(size.riskAmt, 2)})${size.capped ? ', ограничен максимумом' : ''}${size.belowMin ? ', НИЖЕ минимальной суммы входа' : ''}. Ориентир: фактический размер определяет автоторговля.`);
  else out.push('Размер позиции: не рассчитан (нет выделенной суммы в настройках автоторговли).');
  return out;
};

function body(tier, res, meta, now) {
  const name = meta.name || res.id, ex = meta.exchange || (res.market === 'crypto' ? 'OKX' : 'Мосбиржа');
  const L = [`${name} (${res.id}) · ${MARKET_NAME[res.market] || res.market}`, `Биржа: ${ex} · пара/тикер: ${res.id}`, `Направление: ${dirName(res.dir)}`, quoteLine(res, now), `Горизонт: ${HZ_NAME[res.hz] || res.hz}`, `Таймфреймы: ${tfLine(meta)}`, `Индикаторы: ${cnt(res)}`, `Техническое подтверждение: ${res.techScore}/100 (по ${res.coverage}% индикаторов). ${NO_PROB}.`, '', ...tableLines(res), ''];
  if (tier === 'WATCH') L.push(`Причина попадания: ${res.why}`, '', res.missing.length ? 'Ждём для перехода на POTENTIAL:' : 'Условия POTENTIAL выполнены.', ...res.missing.map((m) => `• ${m}`), '', ...newsBlock(res, now));
  if (tier === 'POTENTIAL') {
    L.push('Положительные факторы:', ...(res.positives.length ? res.positives.map((m) => `+ ${m}`) : ['нет']), 'Отрицательные факторы:', ...(res.negatives.length ? res.negatives.map((m) => `− ${m}`) : ['нет']), '', ...plan(res, meta.size), '', res.missing.length ? 'Чего не хватает до TOP SIGNAL:' : 'Условия TOP SIGNAL выполнены.', ...res.missing.map((m) => `• ${m}`), '', ...newsBlock(res, now));
  }
  if (tier === 'TOP') {
    const vol = res.table.find((r) => r.id === 'volume'), adx = res.table.find((r) => r.id === 'adx');
    L.push(`Подтверждение объёмом: ${vol.reason}`, `Состояние рынка: ${adx.reason}`, '', ...plan(res, meta.size), '', ...newsBlock(res, now), '', 'Основные риски:', ...res.risks.map((m) => `• ${m}`), '', `Причина высшего уровня: выполнены все ${res.conditions.length} проверок (тренд, объём и структура подтверждают, вердикт ядра автоторговли ${res.core.verdict}, правила входа автоторговли пройдены).`);
  }
  L.push('', `Статус: ${TIER_STATUS[tier]}`, 'Не гарантия прибыли; TOP SIGNAL не обходит ограничения автоторговли. Виртуальный расчёт.');
  return L;
}
const TRANSITION = { enter: 'Новый в списке', up: '⬆ Повышен', down: '⬇ Понижен', update: '🔄 Обновление' };

// n: уведомление tierstate; res: результат classify (может отсутствовать у выбывших); meta: { name, exchange, roles, size, now }.
export function format(n, res, meta = {}) {
  const now = Number.isFinite(meta.now) ? meta.now : Date.now(), name = meta.name || (n.key || '').split(':')[1] || '', dir = n.dir || (res && res.dir) || null;
  if (n.kind === 'cancel') return `❌ СИГНАЛ ОТМЕНЁН · ${name} · ${TIERS_RU[n.from] || ''} ${dirName(meta.prevDir || null) === 'НЕ ОПРЕДЕЛЕНО' ? '' : dirName(meta.prevDir)}\nПричина: ${n.reason}\nУсловия входа по прежнему направлению потеряны. ${fmtT(n.at)}`.replace(/\s+\n/g, '\n');
  if (n.kind === 'dropped') return `⚪ АКТИВ ИСКЛЮЧЁН ИЗ НАБЛЮДЕНИЯ · ${name} (${TIERS_RU[n.from]} → ОТКЛОНЁН)\nПричина: ${n.reason || 'условия отбора больше не выполняются'}\nУсловия входа потеряны. ${fmtT(n.at)}`;
  if (!res || !HEAD[n.tier]) return `${name}: ${TRANSITION[n.kind] || n.kind} → ${TIERS_RU[n.tier] || n.tier}`;
  const head = [HEAD[n.tier], n.kind !== 'enter' ? `${TRANSITION[n.kind]}${n.from && n.kind !== 'update' ? `: ${TIERS_RU[n.from]} → ${TIERS_RU[n.tier]}` : ''}${n.reason ? ` · ${n.reason}` : ''}` : '', `Сформировано: ${fmtT(n.at)}`].filter(Boolean);
  return [...head, '', ...body(n.tier, res, meta, now)].join('\n').slice(0, LIMIT);
}

export function notBought(name, dir, code, text, at) {
  return `⚠ TOP SIGNAL НЕ КУПЛЕН · ${name} ${dirName(dir)}\nПричина: ${reasonText(code, text)}\nТорговый исполнитель применил свои ограничения; сигнал остаётся в списке. ${fmtT(at)}`;
}

// Тестовые примеры всех трёх уровней: вымышленные данные, настоящие функции отбора и форматирования.
const L3 = (e, m, r) => ({ ema: e, macd: m, rsi: r });
function demoAn({ P, C, verdict, vol }) {
  return { core: 'core-1', market: 'crypto', id: 'DEMO-USDT', hz: 'mid', calcAt: 0, verdict, dir: 'long', strength: 85, quality: { status: 'ok', reasons: [] }, signature: 's',
    spec: { roles: { primary: '4h', confirm: '1d', entry: '1h' }, ema: [20, 50, 200], stopK: 2, tpK: 4, minRR: 1.5 }, scores: { long: 0.9, short: -0.9 },
    tfs: { '4h': { role: 'primary', values: { price: 100, atr: 2, volRatio: vol, rsi: 58, macdHist: 1 }, lights: { long: P, short: L3('red', 'red', 'red') } }, '1d': { role: 'confirm', values: {}, lights: { long: C, short: L3('red', 'red', 'red') } } },
    plan: { dir: 'long', entry: 100, stop: 96, tp: 108, atr: 2, stopK: 2, tpK: 4, rrNet: 1.9, minRR: 1.5 }, reasons: ['r'] };
}
export function examples(now = Date.now()) {
  const g = (o = {}) => ({ now, price: 100, quoteAt: now - 60e3, adx: { adx: 31, pdi: 30, mdi: 12 }, struct: { ok: true, reasons: [], last: { type: 'BOS', dir: 1 }, quality: 'pullback' }, levels: { supports: [{ p: 95, n: 3 }], resistances: [{ p: 112, n: 2 }] },
    news: { verdict: 'confirm', items: [{ s: 1, t: 'Пример заголовка новости (вымышленный)', u: 'https://example.com/news/1', d: Math.floor(now / 1000) - 5400, rel: 'asset', w: 'пример причины' }] }, gate: { ok: true }, ...o });
  const meta = { name: 'Демо-актив', exchange: 'OKX', roles: { primary: '4h', confirm: '1d', entry: '1h' }, now, size: sizeFor({ budget: 1000, riskPct: 1, entry: 100, stop: 96 }) };
  const set = [
    ['WATCH', classify(demoAn({ P: L3('green', 'yellow', 'yellow'), C: L3('yellow', 'yellow', 'yellow'), verdict: 'WAIT', vol: 1.1 }), g({ adx: { adx: 15, pdi: 20, mdi: 18 }, struct: { ok: true, reasons: [], last: null }, gate: null, news: { verdict: 'none', items: [] } }))],
    ['POTENTIAL', classify(demoAn({ P: L3('green', 'green', 'green'), C: L3('green', 'green', 'green'), verdict: 'WAIT', vol: 0.8 }), g({ struct: { ok: true, reasons: [], last: null } }))],
    ['TOP', classify(demoAn({ P: L3('green', 'green', 'green'), C: L3('green', 'green', 'green'), verdict: 'STRONG_LONG', vol: 1.3 }), g())],
  ];
  return set.map(([want, res]) => ({ want, tier: res.tier, res, meta, text: `🧪 ТЕСТОВЫЙ ПРИМЕР (данные вымышленные, сделки нет)\n\n` + format({ kind: 'enter', key: 'crypto:DEMO-USDT:mid', tier: res.tier, from: null, at: now, reason: '' }, res, meta) }));
}
