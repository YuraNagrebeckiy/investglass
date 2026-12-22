// Отчёт «почему автоторговля не вошла в сделку»: чистые функции без страницы и сети.
// Для каждого кандидата из списка автоторговли записывается то, что решают те же правила, что и в торговле: вердикт ядра, сила, цвета индикаторов, решение проверки входа и причина отказа.
// Тихие отказы (сигнала больше нет, дубль) в обычный журнал не пишутся, здесь они сохраняются с пояснением. Стратегия и правила входа этим модулем не меняются.
const MAX_PASSES = 8;
const COLOR = { green: 'зелёный', yellow: 'жёлтый', red: 'красный' };

export const REASONS_RU = {
  no_data: 'нет данных для расчёта', bad_quality: 'данных недостаточно для расчёта', no_plan: 'сигнал есть, но план (стоп и тейк) не рассчитан',
  no_signal: 'сигнала нет: при пересчёте вердикт не LONG и не SHORT', long_disabled: 'Long выключен в настройках', short_disabled: 'Short выключен в настройках',
  not_strong: 'включён режим «только сильные», а сигнал обычный', weak: 'сила сигнала ниже порога «Мин. сила»', stale: 'расчёт устарел (старше 20 минут)',
  no_price: 'нет текущей цены', no_atr: 'ATR недоступен', chased: 'цена ушла от точки сигнала больше чем на 0,5 ATR', entry_red: 'на младшем таймфрейме есть красный индикатор против сделки',
  no_entry_tf: 'нет данных младшего таймфрейма', max_open: 'нет свободных мест: открыто максимум позиций', class_off: 'счёт этого рынка выключен в автоторговле', no_account: 'нет счёта автоторговли',
  cash_below_min: 'свободных денег меньше минимальной суммы входа', size_below_min: 'размер сделки меньше минимальной суммы входа', no_budget: 'не хватает выделенных денег', lot_above_max: 'один лот дороже максимальной суммы входа',
  bad_limits: 'максимум суммы входа меньше минимума', duplicate: 'по этому сигналу сделка уже открывалась', error: 'ошибка проверки',
};
export const reasonRu = (code) => REASONS_RU[code] || code || '';

export function lightsText(L) {
  if (!L) return 'нет данных';
  const f = (x) => (x ? COLOR[x] || x : 'нет');
  return `EMA ${f(L.ema)}, MACD ${f(L.macd)}, RSI ${f(L.rsi)}`;
}
const r = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

// c: кандидат { market, id, name, hz }; an: результат analyzeHorizon; gate: результат entryGate; size: результат openWithLimits (если вход прошёл правила).
export function makeRecord({ c, cls, an, price, gate, size, openPos, now, note }) {
  const base = { t: now, key: `${c.market}:${c.id}:${c.hz}`, name: c.name || c.id, market: c.market, id: c.id, hz: c.hz, cls };
  if (note) return { ...base, decision: note.decision || 'отказ', reason: note.reason, text: note.text || reasonRu(note.reason) };
  const roles = (an && an.spec && an.spec.roles) || {}, dir = an && an.dir, tfs = (an && an.tfs) || {};
  const L = (tf) => (tf && tfs[tf] && dir && tfs[tf].lights ? tfs[tf].lights[dir] : null), p = an && an.plan, P = tfs[roles.primary];
  const rec = {
    ...base, verdict: an ? an.verdict : null, dir: dir || null, strength: an ? an.strength : null, quality: an && an.quality ? an.quality.status : null,
    qualityNote: an && an.quality && an.quality.reasons && an.quality.reasons.length ? an.quality.reasons.slice(0, 3).join('; ') : '',
    why: an && an.reasons ? an.reasons.join('; ').slice(0, 320) : '',
    tfs: { primary: roles.primary || null, confirm: roles.confirm || null, entry: roles.entry || null },
    lights: { primary: lightsText(L(roles.primary)), confirm: lightsText(L(roles.confirm)), entry: lightsText(L(roles.entry)) },
    price: r(price, 8), entryPrice: p ? r(p.entry, 8) : null, stop: p ? r(p.stop, 8) : null, tp: p ? r(p.tp, 8) : null, rrNet: p ? r(p.rrNet) : null,
    atrPct: p && p.entry > 0 ? r((p.atr / p.entry) * 100) : null, volRatio: P && P.values ? r(P.values.volRatio) : null, calcAt: an ? an.calcAt : null,
  };
  if (openPos) return { ...rec, decision: 'в сделке', reason: 'already_open', text: 'позиция по этому активу уже открыта' };
  if (gate && !gate.ok) return { ...rec, decision: 'отказ', reason: gate.reason, text: gate.text || reasonRu(gate.reason) };
  if (size && !size.ok) return { ...rec, decision: 'отказ', reason: size.reason, text: size.text || reasonRu(size.reason) };
  return { ...rec, decision: 'вход возможен', reason: '', text: 'все правила входа выполнены; автоторговля должна открыть позицию на проходе', chaseAtr: gate && gate.chaseAtr != null ? r(gate.chaseAtr) : null };
}

export const pushPass = (passes, pass, max = MAX_PASSES) => [...(passes || []), pass].slice(-max);

export function summaryOf(recs) {
  const s = { total: recs.length, enter: 0, open: 0, reject: 0, byReason: {} };
  for (const x of recs) {
    if (x.decision === 'вход возможен') s.enter++;
    else if (x.decision === 'в сделке') s.open++;
    else { s.reject++; s.byReason[x.reason] = (s.byReason[x.reason] || 0) + 1; }
  }
  return s;
}

const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const iso = (t) => (t ? new Date(t).toISOString().replace('T', ' ').slice(0, 19) : '');
export const CSV_HEAD = ['Проход', 'Актив', 'Рынок', 'Горизонт', 'Вердикт', 'Сила', 'Решение', 'Причина (код)', 'Причина', 'Основной ТФ', 'Подтверждение', 'Уточнение входа', 'Цена', 'Вход', 'Стоп', 'Тейк', 'R:R', 'ATR %', 'Объём к среднему', 'Пояснение ядра'];
export function csvOf(passes) {
  const rows = [CSV_HEAD.map(q).join(';')];
  for (const p of passes || []) for (const x of p.recs || []) {
    rows.push([iso(p.at), x.name, x.market, x.hz, x.verdict, x.strength, x.decision, x.reason, x.text, x.lights && x.lights.primary, x.lights && x.lights.confirm, x.lights && x.lights.entry, x.price, x.entryPrice, x.stop, x.tp, x.rrNet, x.atrPct, x.volRatio, x.why].map(q).join(';'));
  }
  return '\ufeff' + rows.join('\r\n');
}

// Токены и ключи в отчёт не попадают: telegram и news передаются уже без секретов.
export function reportOf({ now, meta, cfg, passes, decisions, telegram, news }) {
  return { kind: 'investglass-autotrade-diag', version: 1, generatedAt: iso(now), meta: meta || {}, cfg: cfg || {}, passes: passes || [], decisions: decisions || [], telegram: telegram || {}, news: news || {} };
}
