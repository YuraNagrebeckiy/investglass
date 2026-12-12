// Автоматическое закрытие сделки по тейку или стопу: по свечам с момента входа находится, что сработало первым.
// Если в одной свече задеты и стоп, и тейк, считается стоп (осторожная оценка). Цена выхода равна цене тейка или стопа.
import { scanOutcome } from './trade.js';

export function autoOutcome(rec, cs) {
  if (!(+rec.stop > 0) || !(+rec.tp > 0) || !(+rec.price > 0) || !Array.isArray(cs) || cs.length < 2) return null;
  const o = scanOutcome(rec, cs);
  if (o.status !== 'tp' && o.status !== 'stop') return null;
  return { kind: o.status, price: o.hitPrice, at: Math.max(Date.parse(rec.ts) || 0, o.hitT * 1000) };
}

const nf = (x) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(x));
// res: результат из journal.resultOf ({ net, cur, pctEquity }). Текст для всплывающего окна: сработало ли, плюс или минус и сколько.
export function autoText(rec, kind, res) {
  const tp = kind === 'tp', plus = res && res.net >= 0;
  const title = (tp ? 'Тейк сработал' : 'Сработал стоп') + ': ' + rec.symbol;
  if (!res) return { title, text: 'Сделка закрыта автоматически, результат посчитать не удалось.', plus: !!tp, tp };
  const cur = res.cur || '';
  const pct = res.pctEquity != null ? ` (${plus ? '+' : '−'}${nf(res.pctEquity)} % капитала)` : '';
  const word = plus ? 'Прибыль' : 'Убыток';
  return { title, plus, tp, text: `Сделка закрыта автоматически по цене ${rec.exit}. ${word} ${plus ? '+' : '−'}${nf(res.net)} ${cur}${pct} с учётом комиссий. Деньги с результатом возвращены на счёт.` };
}
