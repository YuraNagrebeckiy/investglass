// Запись сделок автоторговли в «Кабинет»: каждая виртуальная позиция проводится на счёте брокера как обычная сделка из журнала (покупка и закрытие, налоговая база по Мосбирже),
// а деньги берутся из замороженного резерва и возвращаются в него. Резерв остаётся позицией «Автоторговля (резерв)» и равен свободным деньгам виртуального счёта.
// Вместе с проводкой в позиции кабинета сохраняется полная копия позиции автоторговли (поле auto), чтобы после потери базы браузера её можно было восстановить.
// В операции закрытия хранятся данные выхода (поле autoClose): по ним другое устройство закрывает свою копию позиции теми же цифрами (engine/adopt.js).
// Операции проводятся одной проводкой кабинета и имеют постоянные номера (autoopen-<id>, autoclose-<id>): повторный вызов ничего не меняет. Чистые функции без страницы.
import { openTrade, closeTrade, cashCur } from './tradeops.js';
import { frozenOf, freezeId } from './cabinetlink.js';

const r2 = (x) => Math.round(x * 100) / 100;
const r8 = (x) => Math.round(x * 1e8) / 1e8;
const clone = (s) => JSON.parse(JSON.stringify(s));
const marketOf = (cls) => (cls === 'crypto' ? 'crypto' : 'stock');
const rnd = (cur, x) => (cur === 'RUB' ? r2(x) : r8(x));
export const mirrorId = (pos) => 'auto:' + pos.id;
export const marginOf = (p) => (p.margin > 0 ? p.margin : p.qty * p.entry);

// Забрать деньги из лотов валюты (как в tradeops.takeLots): возвращает стоимость в рублях.
function takeLots(br, cur, qty) {
  const lots = (br.lots && br.lots[cur]) || [];
  let left = qty, basis = 0, lastUnit = lots.length ? lots[lots.length - 1].unit : 0;
  while (left > 1e-9 && lots.length) {
    const lot = lots[0], take = Math.min(lot.qty, left);
    basis += take * lot.unit; lastUnit = lot.unit; lot.qty = r8(lot.qty - take); left = r8(left - take);
    if (lot.qty <= 1e-9) lots.shift();
  }
  return basis + left * lastUnit;
}
// Из резерва на свободный остаток брокера (state меняется на месте, state уже копия).
function freezeToCash(br, cls, cur, amount, ts) {
  const fp = br.positions[freezeId(cls)];
  fp.margin = rnd(cur, fp.margin - amount); fp.price = fp.margin;
  br.cash[cur] = rnd(cur, (br.cash[cur] || 0) + amount);
  if (cur !== 'RUB') { br.lots = br.lots || {}; (br.lots[cur] = br.lots[cur] || []).push({ qty: amount, unit: fp.unit, ts }); }
}
// Со свободного остатка брокера обратно в резерв.
function cashToFreeze(br, cls, cur, amount, ts) {
  const fp = br.positions[freezeId(cls)];
  const basis = cur === 'RUB' ? amount : takeLots(br, cur, amount), before = fp.margin;
  br.cash[cur] = rnd(cur, (br.cash[cur] || 0) - amount);
  fp.margin = rnd(cur, before + amount); fp.price = fp.margin;
  fp.unit = cur === 'RUB' ? 1 : (before * fp.unit + basis) / (fp.margin || 1);
}

// Вход: позиция автоторговли проводится в кабинете, маржа и комиссия входа уходят из резерва.
export function mirrorOpen(cab, cls, pos, now = Date.now) {
  const id = mirrorId(pos), margin = marginOf(pos), fee = pos.feeIn || 0, need = margin + fee, cur = cashCur(marketOf(cls)), ts = (pos.openedAt ? pos.openedAt * 1000 : now());
  const r = cab.run((s) => {
    const f = frozenOf(s, cls);
    if (!f) return { error: 'Резерва автоторговли в кабинете нет.', noReserve: true };
    if (need > f.margin + 1e-9) return { error: `В резерве ${r2(f.margin)}, а для входа нужно ${r2(need)}.`, short: r2(need - f.margin), need, have: f.margin };
    const s1 = clone(s), br = s1.brokers.find((b) => b.key === f.key);
    if (br.positions && br.positions[id]) return { error: 'Эта сделка уже проведена.', duplicate: true };
    freezeToCash(br, cls, cur, need, ts);
    const o = openTrade(s1, f.key, { id, symbol: pos.symbol, market: marketOf(cls), dir: pos.dir, margin, fee, qty: pos.qty, price: pos.entry, lev: pos.lev || 1, ts });
    if (o.error) return o;
    o.state.brokers.find((b) => b.key === f.key).positions[id].auto = { cls, pos: clone(pos) };
    return o;
  }, { opId: 'autoopen-' + pos.id, now: now() });
  if (r.error && !r.duplicate) return { ok: false, text: r.error, noReserve: !!r.noReserve, short: r.short };
  return { ok: true, duplicate: !!r.duplicate };
}

// Закрытие: маржа с результатом возвращается на счёт и дальше в резерв (если резерв есть). pos.net: итог после всех затрат, как в симуляторе.
// В операцию записываются данные выхода (autoClose), чтобы другое устройство могло закрыть свою копию позиции теми же цифрами.
export function mirrorClose(cab, pos, now = Date.now) {
  const id = mirrorId(pos), credit = marginOf(pos) + pos.net + (pos.feeIn || 0), ts = (pos.exitT ? pos.exitT * 1000 : now());
  const autoClose = { id: pos.id, exit: pos.exit, exitT: pos.exitT || Math.floor(ts / 1000), net: pos.net, gross: pos.gross, feeOut: pos.feeOut, reason: pos.exitReason || null };
  let missing = false;
  const r = cab.run((s) => {
    const b = s.brokers.find((x) => x.positions && x.positions[id]);
    if (!b) { missing = true; return { error: 'Позиции нет на счёте кабинета.', missing: true }; }
    const cls = (b.positions[id].auto && b.positions[id].auto.cls) || pos.cls || (b.kind === 'crypto' ? 'crypto' : 'moex');
    const c = closeTrade(s, b.key, { id, credit, net: pos.net, exitPrice: pos.exit, ts });
    if (c.error) return c;
    const br = c.state.brokers.find((x) => x.key === b.key);
    if (c.back > 0 && br.positions && br.positions[freezeId(cls)]) cashToFreeze(br, cls, c.cur, c.back, ts);
    return c;
  }, { opId: 'autoclose-' + pos.id, now: now(), extra: { autoClose } });
  if (r.error && !r.duplicate && !missing) return { ok: false, text: r.error };
  return { ok: true, missing, duplicate: !!r.duplicate };
}

// Отмена входа, если запись в базу автоторговли не удалась: всё возвращается в резерв без результата.
export const mirrorCancel = (cab, pos, now = Date.now) => mirrorClose(cab, { ...pos, net: 0, exit: pos.entry, exitT: null, exitReason: 'cancel' }, now);

// Приведение к общему виду: открытые позиции без отметки проводятся, закрытые с отметкой закрываются. Отметки пишутся в базу автоторговли.
export async function syncMirror(simStore, cab, cls, now = Date.now) {
  const done = [], failed = [];
  for (const p of await simStore.listPositions()) {
    if (p.archived) continue;
    const q = { ...p, cls };
    if (p.status !== 'closed' && !p.mirrored) {
      const r = mirrorOpen(cab, cls, q, now);
      if (!r.ok) { failed.push({ id: p.id, text: r.text }); continue; }
      await simStore.backend.batch([{ op: 'put', store: 'positions', value: { ...p, mirrored: true } }]); done.push(p.id);
    } else if (p.status === 'closed' && p.mirrored && !p.mirrorClosed) {
      const r = mirrorClose(cab, q, now);
      if (!r.ok) { failed.push({ id: p.id, text: r.text }); continue; }
      await simStore.backend.batch([{ op: 'put', store: 'positions', value: { ...p, mirrorClosed: true } }]); done.push(p.id);
    }
  }
  return { done, failed };
}

// Позиции автоторговли, найденные в кабинете (для восстановления после потери базы): { id, cls, pos }.
export function mirroredIn(state, cls) {
  const out = [];
  for (const b of state.brokers) for (const [k, p] of Object.entries(b.positions || {})) if (k.startsWith('auto:') && p.auto && p.auto.cls === cls) out.push({ id: k.slice(5), cls, pos: p.auto.pos, margin: p.margin });
  return out;
}
