// Разбор сделки для «Кабинета»: единый вид записи (из журнала или автоторговли), причины входа и выхода, сравнение с текущей ценой и список замечаний.
// Модуль чистый: свечи и время приходят снаружи, поэтому он проверяется тестами без браузера.
const num = (x) => { if (x === null || x === undefined || x === '') return null; const v = Number(x); return Number.isFinite(v) ? v : null; };
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const sg = (x, d = 2) => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d);
export const EXIT_TEXT = {
  tp: 'Сработал тейк: цена дошла до целевого уровня.', tp_gap: 'Сработал тейк с гэпом: цена перепрыгнула уровень, исполнение по цене открытия.',
  stop: 'Сработал стоп: цена дошла до защитного уровня.', stop_gap: 'Сработал стоп с гэпом: цена перепрыгнула уровень, исполнение хуже стопа.',
  time: 'Закрыто по времени: ни тейк, ни стоп не сработали за отведённый срок.', manual_close: 'Закрыто вручную по текущей цене.',
};
const lightName = (c) => { const s = String(c || '').toLowerCase(); return /green|зел/.test(s) ? 'зелёный' : /red|крас/.test(s) ? 'красный' : /yellow|жёл|жел|amber|orange/.test(s) ? 'жёлтый' : null; };

export function journalEntryWhy(r) {
  const parts = [], L = r.lights || {};
  const names = [['MACD', L.macd], ['EMA', L.ema], ['RSI', L.rsi]].map(([n, c]) => [n, lightName(c)]).filter(([, w]) => w);
  if (names.length) parts.push('светофор: ' + names.map(([n, w]) => `${n} ${w}`).join(', '));
  const verdict = L.overall || r.verdict;
  if (verdict) parts.push(`итог анализа «${verdict}»`);
  if (num(r.consensus) != null) parts.push(`согласие таймфреймов ${nf(num(r.consensus))}`);
  const s = r.setup && r.setup.structure && r.setup.structure.last;
  if (s && s.type) parts.push(`структура: ${s.type}${s.dir === 1 ? ' вверх' : s.dir === -1 ? ' вниз' : ''}`);
  if (r.horizon) parts.push('горизонт ' + r.horizon);
  let t = parts.length ? `Вход ${r.dir === 'short' ? 'Short' : 'Long'} по сигналу: ${parts.join('; ')}.` : 'Причина входа в записи не сохранена.';
  if (r.planNote) t += ' Заметка: ' + r.planNote;
  return t;
}
export function journalExitWhy(r, kind) {
  if (kind === 'tp') return 'Сработал тейк: цена дошла до целевого уровня, сделка закрыта автоматически.';
  if (kind === 'stop') return 'Сработал стоп: цена дошла до защитного уровня, сделка закрыта автоматически.';
  return 'Закрыто вручную' + (r.exitNote ? ': ' + r.exitNote : '.') + (r.exitFixedTs ? ' Цена выхода исправлена вручную.' : '');
}
export function fromJournal(r, res) {
  const closed = r.status === 'closed' && num(r.exit) != null;
  const entryTs = Date.parse(r.ts), exitTs = closed ? Date.parse(r.exitTs) : NaN, note = String(r.exitNote || '');
  const kind = closed ? (r.outcome && r.outcome.kind) || (/^Автоматически закрыто по тейку/.test(note) ? 'tp' : /^Автоматически закрыто по стопу/.test(note) ? 'stop' : 'manual') : null;
  return {
    src: 'journal', id: 'j' + r.id, symbol: r.symbol, name: r.symbol, market: r.market, dir: r.dir === 'short' ? 'short' : 'long',
    entryTs: Number.isFinite(entryTs) ? entryTs : null, entry: num(r.price), stop: num(r.stop), tp: num(r.tp), stop0: num(r.stop0 ?? r.stop), tp0: num(r.tp0 ?? r.tp), qty: num(r.qty),
    status: closed ? 'closed' : 'open', exit: closed ? num(r.exit) : null, exitTs: Number.isFinite(exitTs) ? exitTs : null, exitKind: kind, gap: false,
    net: res ? res.net : null, gross: res ? res.gross : null, fees: res ? res.fees : null, cur: res ? res.cur : (r.market === 'crypto' ? 'USDT' : '₽'),
    pnlR: num(r.pnlR), pnlPct: num(r.pnlPct), entryWhy: journalEntryWhy(r), exitWhy: closed ? journalExitWhy(r, kind) : '', moves: Array.isArray(r.moves) ? r.moves : [], lights: r.lights || null, raw: r,
  };
}
const kindOfAuto = (x) => (/^tp/.test(x) ? 'tp' : /^stop/.test(x) ? 'stop' : x === 'time' ? 'time' : 'manual');
export function autoEntryWhy(p, dec) {
  const bits = ['все правила «идеального входа» выполнены'];
  if (dec && dec.verdict) bits.push(`вердикт анализа «${dec.verdict}»`);
  if (dec && num(dec.strength) != null) bits.push(`сила сигнала ${nf(num(dec.strength), 0)}`);
  if (dec && dec.hz) bits.push(`горизонт ${dec.hz}`);
  if (dec && num(dec.price) != null) bits.push(`цена сигнала ${nf(num(dec.price), 6)}`);
  if (num(p.riskAmount) != null) bits.push(`риск на сделку ${nf(num(p.riskAmount))}`);
  return `Автоматический вход ${p.dir === 'short' ? 'Short' : 'Long'}: ${bits.join('; ')}.`;
}
export function autoExitWhy(p) {
  const base = EXIT_TEXT[p.exitReason] || 'Закрыто: ' + (p.exitReason || 'причина не записана');
  return base + (num(p.net) != null ? ` Итог ${sg(num(p.net))}.` : '');
}
export function fromAuto(p, dec, cls) {
  const closed = p.status === 'closed' && num(p.exit) != null, dir = p.dir === 'short' ? 'short' : 'long', d = dir === 'short' ? -1 : 1;
  const entry = num(p.entry), exit = closed ? num(p.exit) : null, ex = num(p.exitT);
  const crypto = cls === 'crypto' || p.market === 'crypto';
  return {
    src: 'auto', id: 'a' + (cls || '') + ':' + p.id, symbol: p.symbol || String(p.id).split(':')[1] || '', name: p.name || p.symbol, market: p.market, dir,
    entryTs: num(p.openedAt) != null ? num(p.openedAt) * 1000 : (num(p.fillT) != null ? num(p.fillT) * 1000 : null), entry, stop: num(p.stop), tp: num(p.tp), stop0: num(p.stop0 ?? p.stop), tp0: num(p.tp0 ?? p.tp), qty: num(p.qty),
    status: closed ? 'closed' : 'open', exit, exitTs: closed && ex != null ? ex * 1000 : null, exitKind: closed ? kindOfAuto(String(p.exitReason || '')) : null, gap: /_gap$/.test(String(p.exitReason || '')),
    net: closed ? num(p.net) : null, gross: closed ? num(p.gross) : null, fees: (num(p.feeIn) || 0) + (num(p.feeOut) || 0), cur: crypto ? 'USDT' : '₽',
    pnlR: closed ? num(p.pnlR) : null, pnlPct: closed && entry ? d * (exit / entry - 1) * 100 : null,
    entryWhy: autoEntryWhy(p, dec), exitWhy: closed ? autoExitWhy(p) : (p.status === 'review' ? 'Позиция помечена «проверить»: не хватало свежих данных для отслеживания.' : ''), moves: [], lights: null, tf: p.tf || null, raw: p,
  };
}

const barSec = (cs) => (cs.length > 1 ? Math.max(1, cs[1].t - cs[0].t) : 3600);
const firstIdx = (arr, f) => arr.findIndex(f);

// Сравнение с текущей ценой, ход цены за время сделки и после неё, список замечаний. cs: свечи [{t (сек), o, h, l, c}], now: мс.
export function analyze(rec, cs, now = Date.now()) {
  const d = rec.dir === 'short' ? -1 : 1, out = { current: null, path: null, findings: [] }, F = (kind, text) => out.findings.push({ kind, text });
  const entry = rec.entry, closed = rec.status === 'closed', risk = rec.stop0 != null && entry != null ? Math.abs(entry - rec.stop0) || null : null;
  const rr = risk && rec.tp0 != null ? Math.abs(rec.tp0 - entry) / risk : null;
  const pnlR = rec.pnlR != null ? rec.pnlR : (closed && risk ? (d * (rec.exit - entry)) / risk : null);
  const bars = Array.isArray(cs) ? cs.filter((c) => c && Number.isFinite(c.t)) : [];
  let last = null, inTrade = [], after = [];
  if (bars.length && rec.entryTs != null) {
    const dur = barSec(bars), t0 = rec.entryTs / 1000, t1 = (closed && rec.exitTs != null ? rec.exitTs : now) / 1000;
    last = bars[bars.length - 1].c;
    inTrade = bars.filter((c) => c.t + dur > t0 && c.t <= t1);
    if (closed && rec.exitTs != null) after = bars.filter((c) => c.t >= t1);
  }
  if (last != null && entry) {
    const cur = { price: last, sincePct: d * (last / entry - 1) * 100, rawPct: (last / entry - 1) * 100 };
    if (closed) { cur.afterExitPct = rec.exit ? d * (last / rec.exit - 1) * 100 : null; cur.holdGross = rec.qty ? d * (last - entry) * rec.qty : null; }
    else {
      cur.floatR = risk ? (d * (last - entry)) / risk : null;
      if (rec.stop != null) cur.toStopPct = d > 0 ? ((last - rec.stop) / last) * 100 : ((rec.stop - last) / last) * 100;
      if (rec.tp != null) cur.toTpPct = d > 0 ? ((rec.tp - last) / last) * 100 : ((last - rec.tp) / last) * 100;
      cur.floatGross = rec.qty ? d * (last - entry) * rec.qty : null;
    }
    out.current = cur;
  }
  if (inTrade.length && entry) {
    const hi = Math.max(...inTrade.map((c) => c.h)), lo = Math.min(...inTrade.map((c) => c.l));
    const mfe = Math.max(0, d > 0 ? (hi - entry) / entry : (entry - lo) / entry), mae = Math.max(0, d > 0 ? (entry - lo) / entry : (hi - entry) / entry);
    const hitStop = rec.stop0 != null && inTrade.some((c) => (d > 0 ? c.l <= rec.stop0 : c.h >= rec.stop0)), hitTp = rec.tp0 != null && inTrade.some((c) => (d > 0 ? c.h >= rec.tp0 : c.l <= rec.tp0));
    out.path = { mfe, mae, mfeR: risk ? (mfe * entry) / risk : null, maeR: risk ? (mae * entry) / risk : null, hitStop, hitTp };
  }
  if (after.length) {
    const iTp = rec.tp0 != null ? firstIdx(after, (c) => (d > 0 ? c.h >= rec.tp0 : c.l <= rec.tp0)) : -1, iSt = rec.stop0 != null ? firstIdx(after, (c) => (d > 0 ? c.l <= rec.stop0 : c.h >= rec.stop0)) : -1;
    out.after = { tpFirst: iTp >= 0 && (iSt < 0 || iTp < iSt), stopFirst: iSt >= 0 && (iTp < 0 || iSt < iTp), both: iTp >= 0 && iTp === iSt };
  }
  const A = out.after || {}, P = out.path;
  if (rr != null) F(rr < 1.5 ? 'warn' : 'info', rr < 1.5 ? `Соотношение прибыли к риску по плану 1 к ${nf(rr)}: ниже 1 к 1,5. При такой разнице нужна высокая доля удачных сделок.` : `Соотношение прибыли к риску по плану 1 к ${nf(rr)}.`);
  const viol = (rec.moves || []).filter((m) => m.violation).length;
  if (viol) F('bad', `Стоп сдвигали против позиции (${viol}): это нарушение плана, убыток мог вырасти.`);
  else if ((rec.moves || []).length) F('info', `Стоп или тейк двигали вручную: ${(rec.moves || []).length}.`);
  if (rec.lights) {
    const ls = ['macd', 'ema', 'rsi'].map((k) => [k.toUpperCase(), lightName(rec.lights[k])]);
    const reds = ls.filter(([, w]) => w === 'красный').map(([n]) => n), yel = ls.filter(([, w]) => w === 'жёлтый').map(([n]) => n);
    if (reds.length) F('warn', `Вход при красном сигнале индикатора: ${reds.join(', ')}.`);
    else if (yel.length >= 2) F('warn', `Два индикатора из трёх не подтверждали вход (жёлтые: ${yel.join(', ')}).`);
    else if (ls.every(([, w]) => w === 'зелёный')) F('ok', 'На входе все три индикатора были зелёными.');
  }
  if (closed) {
    const k = rec.exitKind, rs = pnlR != null ? sg(pnlR) + ' R' : '';
    if (k === 'tp') F('ok', `Тейк сработал, сделка прошла по плану${rs ? ': ' + rs : ''}.`);
    else if (k === 'stop') {
      if (pnlR != null && pnlR < -1.2) F('bad', `Убыток ${rs} больше запланированного риска: стоп исполнился хуже уровня (гэп или проскальзывание).`);
      else F('info', `Сработал стоп, убыток ограничен планом${rs ? ': ' + rs : ''}.`);
      if (P && P.mfeR != null && P.mfeR >= 1) F('warn', `Перед стопом цена уходила в вашу сторону на ${nf(P.mfeR)} R (${sg(P.mfe * 100)} %). Фиксация части прибыли или стоп в безубыток сохранили бы результат.`);
    } else if (k === 'time') F('warn', 'Закрыто по времени: сигнал не реализовался за отведённый срок. Стоит проверить, не слишком ли короткий срок удержания.');
    else {
      const loss = rec.net != null ? rec.net < 0 : pnlR != null && pnlR < 0;
      if (loss) {
        F('warn', `Закрыто вручную с убытком${rs ? ' ' + rs : ''}, до срабатывания стопа.`);
        if (A.tpFirst) F('bad', 'После вашего выхода цена дошла до тейка: выход был преждевременным.');
        else if (A.stopFirst) F('ok', 'После вашего выхода цена дошла бы до стопа: ручной выход уменьшил убыток.');
      } else {
        if (rec.tp0 != null && d * (rec.tp0 - rec.exit) > 0) F('info', `Прибыль зафиксирована вручную до тейка: недобрано ${nf((Math.abs(rec.tp0 - rec.exit) / entry) * 100)} % хода цены.`);
        if (A.tpFirst) F('warn', 'После вашего выхода цена дошла до тейка: часть прибыли осталась на столе.');
        else if (A.stopFirst) F('ok', 'После вашего выхода цена дошла бы до стопа: фиксация прибыли была вовремя.');
      }
    }
    if (rec.gap) F('warn', 'Исполнение с гэпом: цена перепрыгнула уровень, результат отличается от плана.');
    if (rec.gross > 0 && rec.fees != null && rec.fees / rec.gross > 0.25) F('warn', `Комиссии съели ${nf((rec.fees / rec.gross) * 100, 0)} % валовой прибыли: при такой цели сделка чувствительна к издержкам.`);
  } else if (P) {
    if (P.hitStop) F('bad', 'Цена уже достигала стопа, а позиция всё ещё открыта: проверьте, почему она не закрылась.');
    else if (P.hitTp) F('warn', 'Цена уже достигала тейка, а позиция всё ещё открыта: проверьте, почему она не закрылась.');
  }
  if (P) F('info', `За время сделки цена уходила в вашу сторону максимум на ${sg(P.mfe * 100)} %${P.mfeR != null ? ' (' + nf(P.mfeR) + ' R)' : ''}, против на −${nf(P.mae * 100)} %${P.maeR != null ? ' (' + nf(P.maeR) + ' R)' : ''}.`);
  else if (bars.length) F('info', 'Свечи не покрывают время сделки: ход цены внутри неё не посчитан.');
  const order = { bad: 0, warn: 1, ok: 2, info: 3 };
  out.findings.sort((a, b) => order[a.kind] - order[b.kind]);
  return out;
}
export const money = (x, cur) => (x == null ? '—' : `${sg(x)} ${cur}`);
export const fmtTs = (ms) => (Number.isFinite(ms) ? new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export function holdText(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '—';
  const m = Math.round((b - a) / 6e4), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d ? `${d} д ${h} ч` : h ? `${h} ч ${m % 60} мин` : `${m} мин`;
}
export const fmt = { nf, sg };
