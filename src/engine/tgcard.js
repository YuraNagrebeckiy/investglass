// Сообщения Telegram о входе и выходе автоторговли в виде карточки сделки (чистые функции, без сети).
// Номер сделки считается по счёту брокера с начала текущего запуска (архивные сделки прошлых запусков не считаются).
// «Свои деньги» это залог (при плече) или вложенная сумма; объём это сумма с плечом. Проценты считаются от своих денег.
// Суммы по стопу и цели в сообщении о входе расчётные: после комиссий, без фандинга. В сообщении о выходе все суммы фактические.
// Метка платформы (PC или Web, platform.js) добавляется к названию биржи или брокера и к строкам депозитов, чтобы было видно, с какой копии приложения пришло сообщение.
import { scoreLabel } from './score100.js';
import { platformLabel } from '../platform.js';

const HZ = { short: 'краткосрок', mid: 'среднесрок', long: 'долгосрок' };
const REASON = { tp: 'по тейку', tp_gap: 'по тейку с гэпом', stop: 'по стопу', stop_gap: 'по стопу с гэпом', time: 'по времени', manual_close: 'принудительно вручную', liquidation: 'по ликвидации', liquidation_gap: 'по ликвидации с гэпом' };
const fin = Number.isFinite;
const tag = (id) => String(id || '').replace(/-USDT$/i, '').replace(/[^\p{L}\p{N}_]/gu, '_');
const grp = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export const money = (x, d = 2) => { if (!fin(x)) return '—'; const [a, b] = Math.abs(x).toFixed(d).split('.'); return grp(a) + (b ? ',' + b : ''); };
export const signed = (x, d = 2) => { if (!fin(x)) return '—'; const r = +Math.abs(x).toFixed(d); return (r > 0 ? (x > 0 ? '+' : '−') : '') + money(x, d); };
const px = (x) => (fin(x) ? (Math.abs(x) >= 100 ? (+x).toFixed(2) : Math.abs(x) >= 1 ? (+x).toFixed(4) : (+x).toPrecision(4)) : '—');
const exact = (x) => (fin(x) ? String(+(+x).toPrecision(9)).replace('.', ',') : '—');
const pad = (n) => String(n).padStart(2, '0');
export const dt = (ms) => { const d = new Date(ms); return fin(+d) ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)} ${pad(d.getHours())}:${pad(d.getMinutes())}` : '—'; };

export const keyParts = (p) => { const [market, id, hz] = String((p && p.id) || '').split(':'); return { market, id: id || (p && p.symbol) || '', hz }; };

// Номер сделки на счёте брокера: по времени открытия среди неархивных позиций этого счёта.
export function dealNo(list, p) {
  const t = (x) => +x.openedAt || +x.fillT || 0, mine = (list || []).filter((x) => x && !x.archived && x.id !== p.id);
  const before = mine.filter((x) => t(x) < t(p) || (t(x) === t(p) && String(x.id) < String(p.id))).length;
  return String(before + 1).padStart(3, '0');
}

// Расчёт по позиции: залог, объёмы и результат при стопе и при цели (после комиссий, без фандинга; на стопе учтено проскальзывание, как в симуляторе).
export function plan(p) {
  const d = p.dir === 'short' ? -1 : 1, q = +p.qty, e = +p.entry, fr = +p.feeRate || 0, slip = (p.assumptions && +p.assumptions.slip) || 0;
  const stop = fin(p.stop0) ? +p.stop0 : +p.stop, tp = fin(p.tp0) ? +p.tp0 : +p.tp, vol = q * e, margin = p.margin > 0 ? +p.margin : vol, feeIn = fin(p.feeIn) ? +p.feeIn : vol * fr;
  const xs = stop * (1 - d * slip), lev = p.lev > 1 ? +p.lev : 1;
  return { d, q, e, stop, tp, vol, margin, feeIn, lev, tpVol: q * tp, tpFees: feeIn + q * tp * fr, stopNet: d * (xs - e) * q - feeIn - q * xs * fr, tpNet: d * (tp - e) * q - feeIn - q * tp * fr, fund8h: vol * (+p.fundingRate8h || 0), fundRate: +p.fundingRate8h || 0 };
}

export function depositsText(list, platform = platformLabel()) {
  const L = (list || []).filter((x) => x && fin(x.budget) && fin(x.realized)).map((x) => `Брокер - ${x.name} — ${money(x.budget, Number.isInteger(x.budget) ? 0 : 2)} ${x.cur} ${x.realized < 0 ? '−' : '+'} ${money(Math.abs(x.realized))} ${x.cur} = ${money(x.budget + x.realized)} ${x.cur}${platform ? ' ' + platform : ''}`);
  return L.length ? ['💰 Состояние депозитов', ...L].join('\n') : '';
}

// kind: entry | exit. o: { broker, no, deposits: [{ name, cur, budget, realized }], tfs (подпись графиков), why (причина, если графика нет), platform (PC или Web, по умолчанию из platform.js) }.
// Возвращает { caption (до 1000 знаков, влезает в подпись к графику), deposits (отдельный текст), full (всё вместе) }.
export function dealCard(kind, p, o = {}) {
  const { market, id, hz } = keyParts(p), crypto = market === 'crypto', cur = crypto ? 'USDT' : 'RUB', dir = p.dir === 'short' ? 'SHORT' : 'LONG', q = plan(p), lev = q.lev;
  const plat = o.platform !== undefined ? o.platform : platformLabel();
  const own = `Свои деньги${lev > 1 ? ' (залог)' : ''} ${money(q.margin)} ${cur}`, vol = `Объём входа${lev > 1 ? ` (с плечом ×${lev})` : ''} ${money(q.vol)} ${cur}`, onWhat = lev > 1 ? 'на залог' : 'на вложенные';
  const sc = p.analysis && p.analysis.ctx && fin(p.analysis.ctx.score) ? p.analysis.ctx.score : null;
  const broker = `${crypto ? 'Биржа' : 'Брокер'} - ${o.broker || '—'}${plat ? '-' + plat : ''}`, no = o.no || '—', name = `${crypto ? p.symbol || id : p.name || id} (#${tag(id)}) · ${dir} · ${HZ[hz] || hz || '—'}`;
  const gr = o.tfs ? `Графики: ${o.tfs}.` : o.why ? `⚠ График не отправлен: ${o.why}` : '';
  const virt = 'Виртуальная сделка, деньги не настоящие.', L = [];
  if (kind === 'entry') {
    const at = (+p.openedAt || +p.fillT) * 1000 || Date.now(), fund = lev > 1 && q.fund8h > 0 ? `Фандинг ≈ ${money(q.fund8h)} ${cur} за каждые 8 ч (${String(+(q.fundRate * 100).toFixed(4)).replace('.', ',')}% от объёма)` : '';
    L.push(`${broker} Сделка №${no}`, `🟢 Автоторговля: вход ${dt(at)}`, name, `Вход в сделку ${px(q.e)} (${exact(q.e)}) ${cur}`,
      `стоп ${px(q.stop)} (${signed(q.stopNet)} ${cur}, ${signed((q.stopNet / q.margin) * 100)}% ${onWhat})`,
      `цель ${px(q.tp)} (${signed(q.tpNet)} ${cur}, ${signed((q.tpNet / q.margin) * 100)}% ${onWhat})`);
    if (sc !== null) L.push(`Оценка при входе ${sc} из 100 (${scoreLabel(sc)}). Это внутренний балл, а не вероятность.`);
    L.push(gr, own, vol, `Объём на выходе по тейку ${money(q.tpVol)} ${cur}`, `Комиссии по тейку ${money(q.tpFees)} ${cur}`, fund, 'Суммы по стопу и цели расчётные: после комиссий, без фандинга.', virt);
  } else {
    const exit = +p.exit, gross = fin(p.gross) ? +p.gross : q.d * (exit - q.e) * q.q, net = +p.net, move = ((q.d * (exit - q.e)) / q.e) * 100, fees = (fin(p.feeIn) ? +p.feeIn : q.feeIn) + (fin(p.feeOut) ? +p.feeOut : 0), fund = +p.funding || 0;
    L.push(`${broker} Закрытие сделки №${no}`, `${net >= 0 ? '✅' : '🔻'} Автоторговля: выход ${dt((+p.exitT || 0) * 1000 || Date.now())}`, name,
      `Выход из сделки ${REASON[p.exitReason] || p.exitReason || ''}: ${px(exit)} (${exact(exit)}) ${cur}`, `Вход был ${px(q.e)} (${exact(q.e)}) ${cur}`, gr, own, vol,
      `Объём на выходе ${money(q.q * exit)} ${cur}`, `Комиссии ${money(fees)} ${cur}`);
    if (lev > 1 || fund) L.push(`Фандинг ${money(fund)} ${cur}`);
    L.push('Движение цены:', `${signed(move)}% ; ${signed(gross)} ${cur} (до расходов).`, `${signed((net / q.margin) * 100)}% ${onWhat} ${money(q.margin)} ${cur} (после комиссий и фандинга, до налогов).`, `${net >= 0 ? 'Чистая прибыль' : 'Чистый убыток'}: ${signed(net)} ${cur}.`, virt);
  }
  const caption = L.filter(Boolean).join('\n').slice(0, 1000), deposits = depositsText(o.deposits, plat);
  return { caption, deposits, full: (L.filter(Boolean).join('\n') + (deposits ? '\n\n' + deposits : '')).slice(0, 4000) };
}
