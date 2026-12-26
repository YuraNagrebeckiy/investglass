// Сверка базы автоторговли с кабинетом: если открытую позицию уже закрыли в кабинете (другое устройство или кнопка «Закрыть» там), эта база закрывает её теми же данными, а не по новой свече.
// Данные закрытия берутся из операции кабинета (поле autoClose, его пишет mirrorClose в engine/automirror.js). Так результат в базе автоторговли и в кабинете один, и деньги не расходятся.
// Закрываются только позиции, которые уже проводились в кабинете (mirrored), которых там больше нет и для которых найдена операция закрытия. Остальное не трогается.
import { settle } from './simulator.js';

export async function adoptCabinetCloses(simStore, cabState) {
  const inCab = new Set(), byId = new Map(), done = [];
  for (const b of cabState.brokers || []) for (const k of Object.keys(b.positions || {})) if (k.startsWith('auto:')) inCab.add(k.slice(5));
  for (const o of cabState.ops || []) if (o.autoClose && o.autoClose.id && !byId.has(o.autoClose.id)) byId.set(o.autoClose.id, o.autoClose);
  if (!byId.size) return done;
  let account = await simStore.getAccount();
  if (!account) return done;
  for (const p of await simStore.listPositions()) {
    if (p.archived || p.status === 'closed' || !p.mirrored || inCab.has(p.id)) continue;
    const c = byId.get(p.id);
    if (!c || !Number.isFinite(c.exit) || !Number.isFinite(c.net)) continue;
    const position = { ...p, status: 'closed', exit: c.exit, exitT: c.exitT, exitReason: c.reason || 'manual_close', gross: c.gross, feeOut: c.feeOut, net: c.net, pnlR: p.riskAmount > 0 ? c.net / p.riskAmount : null, mirrorClosed: true };
    account = settle(account, position);
    await simStore.commitClose({ account, position });
    done.push(p.id);
  }
  return done;
}
