// Сообщения Telegram о входе и выходе автоторговли: чистые функции без сети. Основа текста приходит из tgmsg.format (заголовок, строка сделки, пометка «виртуальная», время), позиция даёт название, тикер, горизонт, вход, стоп, цель, оценку 0–100 и итог.
// Заголовок как в остальных сообщениях: название, #тикер, направление, горизонт. Подпись к графику не длиннее 1000 знаков (предел Telegram 1024).
import { scoreLabel } from './score100.js';

const HZ = { short: 'краткосрок', mid: 'среднесрок', long: 'долгосрок' };
const fin = Number.isFinite;
const tag = (id) => String(id || '').replace(/-USDT$/i, '').replace(/[^\p{L}\p{N}_]/gu, '_');
const num = (x) => (fin(+x) && x !== null ? (Math.abs(x) >= 100 ? (+x).toFixed(2) : Math.abs(x) >= 1 ? (+x).toFixed(4) : (+x).toPrecision(4)) : '—');
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(2);

// Ключ позиции: рынок:актив:горизонт:направление:время.
export const keyParts = (p) => { const [market, id, hz] = String((p && p.id) || '').split(':'); return { market, id: id || (p && p.symbol) || '', hz }; };

// kind: entry | exit. p: позиция из хранилища. o: { base (текст tgmsg.format), tfs (строка про таймфреймы графиков), why (причина, если графика нет) }.
export function dealMessage(kind, p, o = {}) {
  const { market, id, hz } = keyParts(p), dir = p.dir === 'short' ? 'SHORT' : 'LONG', cur = market === 'crypto' ? 'USDT' : '₽';
  const lines = String(o.base || '').split('\n'), title = lines[0] || (kind === 'entry' ? '🟢 Автоторговля: вход' : '🔔 Автоторговля: выход'), body = lines[1] || '';
  const virt = lines.find((l) => /^Виртуальная сделка/.test(l)), when = lines.length > 1 ? lines[lines.length - 1] : '';
  const sc = p.analysis && p.analysis.ctx && fin(p.analysis.ctx.score) ? p.analysis.ctx.score : null;
  const L = [title, `${p.name || id} (#${tag(id)}) · ${dir} · ${HZ[hz] || hz || '—'}`, body,
    `Вход ${num(p.entry)} · стоп ${num(fin(p.stop0) ? p.stop0 : p.stop)} · цель ${num(fin(p.tp0) ? p.tp0 : p.tp)}`];
  if (kind === 'exit' && fin(p.exit)) L.push(`Выход ${num(p.exit)}${fin(p.net) ? ` · итог ${sg(p.net)} ${cur}${fin(p.pnlR) ? ` (${sg(p.pnlR)} R)` : ''}` : ''}`);
  if (sc !== null) L.push(`Оценка при входе ${sc} из 100 (${scoreLabel(sc)}). Это внутренний балл, а не вероятность.`);
  if (o.tfs) L.push(`Графики: ${o.tfs}`); else if (o.why) L.push(`⚠ График не отправлен: ${o.why}`);
  if (virt) L.push(virt);
  if (when) L.push(when);
  return L.filter(Boolean).join('\n').slice(0, 1000);
}
