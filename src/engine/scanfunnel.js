// Воронка просмотра «Общего анализа»: у каждой монеты записана судьба и причина, ни одна не исчезает без следа.
// Чистые функции без сети и браузера. Модуль только наблюдает: правила допуска, пороги и состав допущенных и недопущенных он не меняет.
export const FATE_TEXT = {
  cut_topn: 'за пределом списка (топ по обороту)',
  junk: 'мусор: цена не положительна или падение за сутки на 60% и больше',
  low_volume: 'оборот ниже порога стиля отбора',
  unsupported: 'ядро к этому классу не применяется',
  no_data: 'нет свечей',
  insufficient: 'данных недостаточно для оценки',
  wait: 'сигнала нет (WAIT)',
  no_trade: 'сигнал отменён проверками ядра (NO_TRADE)',
  rejected: 'сигнал есть, вход не допущен',
  post_filter: 'снят после допуска (свечная фигура или устаревшая копия данных)',
  passed: 'допущен',
  cancelled: 'не просмотрен: просмотр остановлен',
};
export const FATES = Object.keys(FATE_TEXT);
export const REASON_TEXT = {
  young: 'молодая монета: истории меньше, чем нужно для горизонта', no_ema: 'не хватает истории для расчёта EMA', few_bars: 'меньше 35 закрытых свечей',
  no_candles_tf: 'нет свечей нужного таймфрейма', indicators: 'не все индикаторы посчитаны', close_only: 'источник даёт только цену закрытия',
  need_green: 'на основном таймфрейме не все три индикатора зелёные', volume: 'объём ниже 0,5 от среднего', rr: 'прибыль к риску после комиссий ниже минимума',
  no_atr: 'ATR недоступен', plan: 'план сделки не допущен проверкой разумности', no_plan: 'нет плана сделки', no_candles: 'ни один таймфрейм не загрузился',
  error: 'ошибка при расчёте', bond: 'облигации считаются отдельной моделью', stopped: 'просмотр остановлен', after_gate: 'снят после допуска', topn: 'за пределом топ-N', other: 'прочее',
};
export const keyOf = (x) => x.market + ':' + x.id;
const short = (s, n = 200) => String(s == null ? '' : s).slice(0, n);
const has = (s, re) => re.test(String(s || ''));

// Судьба актива, у которого нет направленного вердикта ядра (LONG или SHORT): { fate, reason, codes, text }.
export function classifyAnalysis(an) {
  if (!an) return { fate: 'no_data', reason: 'no_candles', codes: ['no_candles'], text: 'анализ не вернул результат' };
  const q = an.quality || {}, texts = [...(q.reasons || []), ...(an.reasons || [])];
  if (q.status === 'unsupported') return { fate: 'unsupported', reason: 'bond', codes: ['bond'], text: short(texts[0]) };
  const codes = [];
  if (q.status === 'insufficient') {
    for (const t of q.reasons || []) {
      const c = has(t, /истории мало/) ? 'young' : has(t, /недостаточно истории для EMA/) ? 'no_ema' : has(t, /свечей, нужно не меньше/) ? 'few_bars' : has(t, /нет свечей/) ? 'no_candles_tf' : has(t, /не все индикаторы/) ? 'indicators' : has(t, /только цену закрытия/) ? 'close_only' : 'other';
      if (!codes.includes(c)) codes.push(c);
    }
    const first = codes.includes('young') ? 'young' : codes[0] || 'other';
    return { fate: 'insufficient', reason: first, codes, text: short((q.reasons || []).join('; ')) };
  }
  const v = String(an.verdict || '');
  if (v === 'WAIT') return { fate: 'wait', reason: 'need_green', codes: ['need_green'], text: short((an.reasons || [])[0]) };
  if (v === 'NO_TRADE') {
    const t = (an.reasons || [])[0] || '';
    const c = has(t, /объём/) ? 'volume' : has(t, /прибыль к риску/) ? 'rr' : has(t, /ATR/) ? 'no_atr' : 'plan';
    return { fate: 'no_trade', reason: c, codes: [c], text: short(t) };
  }
  return { fate: 'no_trade', reason: 'no_plan', codes: ['no_plan'], text: short(v ? 'вердикт ' + v + ' без плана сделки' : 'вердикта нет') };
}

export function makeEntry(a, hz, fate, reason, text, extra) {
  return { id: a.id, name: a.name || a.id, market: a.market, hz, fate, reason: reason || null, text: text || '', ...(extra || {}) };
}

// Крипта до сканирования: kept точно такой же, как у rows.filter((x) => pass(x, min)); остальные получают судьбу junk или low_volume.
export function splitUniverse(rows, min, pass, isJunk) {
  const kept = rows.filter((x) => pass(x, min)), keep = new Set(kept), dropped = [];
  for (const x of rows) {
    if (keep.has(x)) continue;
    const junk = isJunk(x);
    dropped.push({ id: x.id, name: x.name || x.id, market: 'crypto', fate: junk ? 'junk' : 'low_volume', reason: junk ? 'junk' : 'low_volume', text: junk ? FATE_TEXT.junk : `оборот ${Math.round(+x.vol || 0)} ниже порога ${min}`, vol: x.vol, chg24: x.chg24 });
  }
  return { kept, dropped };
}

// Допущенные ядром, которых нет в итоговом списке окна (после свечных фигур и проверки свежести копии), получают судьбу post_filter.
export function reconcile(entries, finalResults) {
  const fin = new Set((finalResults || []).map(keyOf));
  return entries.map((e) => (e.fate === 'passed' && !fin.has(keyOf(e)) ? { ...e, fate: 'post_filter', reason: 'after_gate', text: FATE_TEXT.post_filter } : e));
}

export function summarize(entries) {
  const byFate = {}, byReason = {};
  for (const f of FATES) byFate[f] = 0;
  for (const e of entries) {
    byFate[e.fate] = (byFate[e.fate] || 0) + 1;
    const r = (byReason[e.fate] ||= {});
    r[e.reason || '-'] = (r[e.reason || '-'] || 0) + 1;
  }
  return { total: entries.length, byFate, byReason };
}

// Контрольная сумма: каждый просмотренный актив встречается в воронке ровно один раз, лишних записей нет.
export function checksum(keys, entries) {
  const cnt = new Map();
  for (const e of entries) cnt.set(keyOf(e), (cnt.get(keyOf(e)) || 0) + 1);
  const want = new Set(keys), missing = keys.filter((k) => !cnt.has(k)), duplicates = [...cnt].filter(([, n]) => n > 1).map(([k]) => k), extra = [...cnt.keys()].filter((k) => !want.has(k));
  return { ok: !missing.length && !duplicates.length && !extra.length && new Set(keys).size === keys.length, expected: keys.length, total: entries.length, missing, duplicates, extra };
}

// Учёт списка крипты до просмотра: raw и usdt известны только при источнике OKX; n это размер списка, cut число монет за его пределами.
export function universeSummary(trace, split, scannedKeys) {
  const t = trace || {}, list = t.list || [], cut = (t.cutIds || []).length, dropped = split ? split.dropped : [], kept = split ? split.kept.length : 0;
  const scanned = (scannedKeys || []).filter((k) => k.startsWith('crypto:')).length;
  const known = Number.isFinite(t.usdt);
  return {
    source: t.source || '', raw: Number.isFinite(t.raw) ? t.raw : null, usdt: known ? t.usdt : null, n: t.n || list.length, taken: list.length, cut,
    junk: dropped.filter((x) => x.fate === 'junk').length, lowVolume: dropped.filter((x) => x.fate === 'low_volume').length, kept, scanned,
    okTotals: known ? t.usdt === list.length + cut : null, okScanned: split ? kept === scanned : null,
  };
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// HTML блока «Воронка по монетам». Чистая функция: принимает уже собранные данные.
export function funnelHtml({ title, at, entries, check, uni, dropped = [], limit = 40 }) {
  const all = [...dropped, ...entries], sum = summarize(all);
  const rows = FATES.filter((f) => sum.byFate[f]).map((f) => {
    const rs = Object.entries(sum.byReason[f] || {}).filter(([r]) => r !== '-').map(([r, n]) => `${esc(REASON_TEXT[r] || r)}: ${n}`).join('; ');
    return `<tr><td>${esc(f)}</td><td>${esc(FATE_TEXT[f])}</td><td>${sum.byFate[f]}</td><td>${rs}</td></tr>`;
  }).join('');
  const u = uni ? `<p class="hint" style="margin:4px 0">Список крипты${uni.source ? ' (' + esc(uni.source) + ')' : ''}: ${uni.raw != null ? 'пар в источнике ' + uni.raw + ', ' : ''}${uni.usdt != null ? 'к USDT без стейблов ' + uni.usdt + ', ' : ''}размер списка ${uni.n}, за пределом ${uni.cut}, мусор ${uni.junk}, ниже порога оборота ${uni.lowVolume}, в просмотр ${uni.kept}.${uni.okTotals === false ? ' <b>Числа списка не сходятся.</b>' : ''}${uni.okScanned === false ? ' <b>Число монет в просмотре не совпадает со списком.</b>' : ''}</p>` : '';
  const ck = check.ok ? `контрольная сумма сходится: ${check.total} записей на ${check.expected} просмотренных` : `<b>контрольная сумма НЕ сходится</b>: нет записей ${check.missing.length}, дублей ${check.duplicates.length}, лишних ${check.extra.length}`;
  const lists = FATES.filter((f) => f !== 'passed' && sum.byFate[f]).map((f) => {
    const arr = all.filter((e) => e.fate === f);
    return `<details style="margin:2px 0"><summary>${esc(FATE_TEXT[f])}: ${arr.length}</summary><div class="hint">${arr.slice(0, limit).map((e) => esc(e.name) + (e.reason ? ' (' + esc(REASON_TEXT[e.reason] || e.reason) + ')' : '')).join(', ')}${arr.length > limit ? ' и ещё ' + (arr.length - limit) : ''}</div></details>`;
  }).join('');
  return `<details id="ogFun" style="margin:8px 0"><summary><b>Воронка по монетам: ${esc(title)}</b> <span class="hint">${check.ok ? 'сходится' : 'не сходится'}${at ? ', ' + new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : ''}</span></summary>${u}<p class="hint" style="margin:4px 0">${ck}.</p><div class="scroll"><table><tr><th>Судьба</th><th>Что значит</th><th>Монет</th><th>Причины</th></tr>${rows}</table></div>${lists}</details>`;
}
