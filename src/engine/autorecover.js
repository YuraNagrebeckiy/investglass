// Восстановление счёта автоторговли по резерву в кабинете. Чистая логика без страницы и сети, зависимости передаются снаружи, поэтому проверяется тестами.
// Зачем: резерв (позиция «Автоторговля (резерв)») лежит в кабинете в localStorage, а виртуальный счёт и позиции автоторговли в IndexedDB. Если база браузера была очищена,
// резерв остаётся замороженным без счёта: торговля не продолжается, а возврат денег не находит счёт. Здесь счёт создаётся заново ровно на сумму резерва, без прибыли и убытка.
// Деньги модуль не двигает: возврат в кабинет делает обычное выключение (thawFunds), ровно один раз и на сумму счёта.
import { newAccount } from './simulator.js';
import { archivePositions } from './autohistory.js';

export const RUNKEY = 'ig_autotrade_run';
export const SNAPKEY = 'ig_autotrade_cfg_run';
export const CURRENCY = { crypto: 'USDT', moex: 'RUB' };
const CLS = ['crypto', 'moex'];
const isOpen = (p) => !p.archived && p.status !== 'closed';

// Что делать с классом: reserve: { margin } или null; account: счёт автоторговли или null; positions: все позиции хранилища.
// mirrored: позиции автоторговли, проведённые в кабинете (engine/automirror.js): по ним счёт и позиции восстанавливаются целиком.
export function planAccount({ reserve, account, positions, mirrored = [] }) {
  if (!reserve) return { action: 'none', reason: 'резерва в кабинете нет' };
  if (account) return { action: 'ok', reason: 'счёт на месте' };
  if (!(reserve.margin > 0) && !mirrored.length) return { action: 'blocked', reason: 'сумма резерва некорректна' };
  const known = new Set(mirrored.map((m) => m.id));
  if ((positions || []).some((p) => isOpen(p) && !known.has(p.id))) return { action: 'blocked', reason: 'в базе есть открытые позиции без счёта: деньги по ним неизвестны, нужна проверка вручную' };
  return { action: 'restore', reason: 'счёта нет, открытых позиций нет' };
}

// Записи для восстановления: закрытые позиции старого счёта помечаются архивными (в итоги нового не входят), счёт создаётся на сумму резерва.
// Со счётом восстанавливаются и позиции из кабинета: свободные деньги = резерв, выделено = резерв + залог и комиссии открытых позиций.
export function restoreOps({ reserve, positions, cls, now = Date.now(), mirrored = [] }) {
  const invested = mirrored.reduce((a, m) => a + (m.pos.margin > 0 ? m.pos.margin : m.pos.qty * m.pos.entry), 0), fees = mirrored.reduce((a, m) => a + (m.pos.feeIn || 0), 0);
  const acc = { ...newAccount(reserve.margin + invested + fees, { currency: CURRENCY[cls], now }), cash: reserve.margin, fees };
  const ids = new Set(mirrored.map((m) => m.id));
  return [
    ...archivePositions((positions || []).filter((p) => !ids.has(p.id))).map((p) => ({ op: 'put', store: 'positions', value: p })),
    { op: 'put', store: 'accounts', value: acc },
    ...mirrored.map((m) => ({ op: 'put', store: 'positions', value: { ...m.pos, id: m.id, status: m.pos.status || 'open', archived: false, mirrored: true } })),
  ];
}

// Настройки при продолжении: счета без резерва выключаются, остальные остаются. Возвращает новую копию и список отключённых.
export function normalizeCfg(cfg, reserves) {
  const next = JSON.parse(JSON.stringify(cfg)), dropped = [];
  for (const c of CLS) if (next[c] && next[c].on && !reserves[c]) { next[c].on = false; dropped.push(c); }
  return { cfg: next, dropped };
}

const money = (x, c) => `${Math.round(x * 100) / 100} ${CURRENCY[c]}`;

// deps: { classes, reserveOf(cls), getStore(cls), now(), log(cls, kind, text) }. Повторный запуск ничего не меняет: счёт уже на месте.
export async function recoverAccounts({ classes = CLS, reserveOf, getStore, now = () => Date.now(), log = async () => {}, mirroredOf = () => [] }) {
  const out = [];
  for (const cls of classes) {
    try {
      const reserve = reserveOf(cls), store = getStore(cls);
      const account = reserve ? await store.getAccount() : null, positions = reserve && !account ? await store.listPositions() : [];
      const mirrored = reserve && !account ? mirroredOf(cls) : [];
      const plan = planAccount({ reserve, account, positions, mirrored });
      if (plan.action === 'restore') {
        if (await store.getAccount()) { out.push({ cls, action: 'ok', reason: 'счёт появился во время проверки' }); continue; }
        await store.backend.batch(restoreOps({ reserve, positions, cls, now: now(), mirrored }));
        await log(cls, 'run:on', `Счёт автоторговли не найден в браузере и создан заново по резерву в кабинете: ${money(reserve.margin, cls)}. Результаты и история прошлого запуска в базе не сохранились; деньги резерва целы и вернутся в кабинет при выключении.${mirrored.length ? ` Открытых позиций восстановлено из кабинета: ${mirrored.length}.` : ''}`);
      } else if (plan.action === 'blocked') {
        await log(cls, 'run:off', `Восстановление счёта не выполнено: ${plan.reason}.`);
      }
      out.push({ cls, ...plan, margin: reserve ? reserve.margin : 0 });
    } catch (e) { out.push({ cls, action: 'error', reason: e.message }); }
  }
  return out;
}

// Где лежат замороженные деньги: по состоянию кабинета.
export function reserveReport(state, reserveOf) {
  return CLS.map((cls) => { const r = reserveOf(cls); return r ? { cls, broker: r.name, brokerId: r.brokerId, margin: r.margin, currency: CURRENCY[cls] } : { cls, none: true }; });
}
