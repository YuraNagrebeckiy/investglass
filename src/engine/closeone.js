// Принудительное закрытие одной позиции автоторговли по текущей цене (кнопка «Закрыть» в «Кабинете» и «Журнале»).
// Формулы те же, что в closeAll (autoloop.js): выход с проскальзыванием против сделки, комиссия выхода, итог не меньше потери всей маржи и комиссии входа; деньги возвращаются на виртуальный счёт.
// store: getAccount, listPositions, commitClose. priceOf(position): текущая цена. Возвращает { ok, position } или { ok: false, text }.
import { settle, marginOf } from './simulator.js';

export async function closeOne(store, id, priceOf, now = Date.now()) {
  const p = (await store.listPositions()).find((x) => x.id === id && x.status !== 'closed');
  if (!p) return { ok: false, text: 'Позиция уже закрыта или не найдена.' };
  let account = await store.getAccount();
  if (!account) return { ok: false, text: 'Счёта автоторговли нет.' };
  let px;
  try { px = await priceOf(p); } catch (e) { return { ok: false, text: 'Не удалось получить цену: ' + e.message }; }
  if (!(px > 0)) return { ok: false, text: 'Нет текущей цены.' };
  const d = p.dir === 'short' ? -1 : 1, slip = (p.assumptions && p.assumptions.slip) || 0, exit = px * (1 - d * slip);
  const gross = d * (exit - p.entry) * p.qty, feeOut = p.qty * exit * p.feeRate, net = Math.max(gross - p.feeIn - feeOut - (p.funding || 0), -marginOf(p) - p.feeIn);
  const position = { ...p, status: 'closed', exit, exitT: Math.floor(now / 1000), exitReason: 'manual_close', gross, feeOut, net, pnlR: p.riskAmount > 0 ? net / p.riskAmount : null };
  account = settle(account, position);
  await store.commitClose({ account, position });
  return { ok: true, position };
}
