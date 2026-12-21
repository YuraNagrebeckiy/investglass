// Облигации в кабинете: кнопка «Купить» после «Сохранить в PDF», списание денег, автоматическое зачисление купонов и погашений в день выплаты,
// уведомление поверх экрана, отчёт по облигациям и ближайшие выплаты в карточке брокера. Подключается через реестр модулей кабинета (cabplug.js).
// Покупается портфель с шага 3 раздела «Облигации» на первый взнос (пополнения в расчёте не покупаются). Количество округляется вниз до целых бумаг.
// Запросы к бирже идут через общий net.js (запасной адрес и свой прокси), как у остальных данных: прямой запрос с телефона часто блокируется, и тогда выплаты не зачислялись молча.
// Состояние последней проверки (bondState) показывается в карточке брокера, там же кнопка «Проверить выплаты сейчас».
import { register } from './cabplug.js';
import { store } from './ledgerstore.js';
import { accountFor } from './engine/tradeops.js';
import { buyBonds, bondPayout, bondCost, bondHoldings, bondValue } from './engine/bondops.js';
import { buildEvents, monthTotals } from './engine/calendar.js';
import { getJson } from './data/net.js';
import { notify } from './alerts.js';
import { play } from './ui.js';

const ISS = 'https://iss.moex.com/iss', TTL = 30 * 60 * 1000;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rub = (x) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x || 0) + ' ₽';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const table = (js, t) => (js[t] ? js[t].data.map((r) => Object.fromEntries(js[t].columns.map((c, i) => [c, r[i]]))) : []);
const get = (u) => getJson(u, { validate: (j) => !!j && typeof j === 'object' });
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const ru = (d) => d.split('-').reverse().join('.');

export const bondPx = {};
export const bondState = { errors: {}, notes: [], checkedAt: 0, credited: 0 };
const sched = {};
let syncing = false;

async function loadSched(secid, from) {
  const coupons = new Map(), amort = new Map();
  for (let start = 0; start < 600; start += 100) {
    const js = await get(`${ISS}/statistics/engines/stock/markets/bonds/bondization/${encodeURIComponent(secid)}.json?iss.meta=off&iss.only=coupons,amortizations&from=${from}&start=${start}&limit=100`);
    const cp = table(js, 'coupons');
    for (const c of cp) if (c.coupondate) coupons.set(c.coupondate, { date: c.coupondate, value: c.value_rub ?? c.value ?? null });
    for (const a of table(js, 'amortizations')) if (a.amortdate) amort.set(a.amortdate, { date: a.amortdate, value: a.value_rub ?? a.value ?? null });
    if (cp.length < 100) break;
  }
  return { coupons: [...coupons.values()], amort: [...amort.values()] };
}
async function loadPrice(secid) {
  const js = await get(`${ISS}/engines/stock/markets/bonds/securities/${encodeURIComponent(secid)}.json?iss.meta=off&iss.only=securities,marketdata&securities.columns=SECID,PREVPRICE,ACCRUEDINT&marketdata.columns=SECID,LAST`);
  const md = table(js, 'marketdata');
  for (const s of table(js, 'securities')) {
    const price = (md.find((m) => m.LAST > 0) || {}).LAST || s.PREVPRICE;
    if (price > 0) return { price, accrued: s.ACCRUEDINT || 0 };
  }
  throw new Error('нет цены');
}

const held = (s) => { const out = []; for (const b of s.brokers) for (const [secid, p] of Object.entries(b.bonds || {})) out.push({ key: b.key, secid, pos: p }); return out; };

// Тот же вид окна, что у уведомлений о тейке и стопе: поверх всего экрана, закрывается кнопкой.
function modal(title, text, { good = true, actions = null } = {}) {
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:14px;overflow:auto';
  ov.innerHTML = `<div style="background:var(--bg,#fff);color:var(--txt,#111);border-radius:20px;padding:18px;max-width:520px;width:100%;box-shadow:0 12px 44px rgba(0,0,0,.5);border-top:6px solid ${good ? '#3F7052' : '#A94841'}"><h3 style="margin:0 0 8px"></h3><div class="bmBody" style="margin:0 0 14px"></div><div class="row bmAct"></div></div>`;
  ov.querySelector('h3').textContent = title;
  ov.querySelector('.bmBody').innerHTML = text;
  const act = ov.querySelector('.bmAct');
  for (const a of actions || [{ t: 'Понятно' }]) {
    const b = document.createElement('button'); b.className = 'btn' + (a.ghost ? ' ghost' : ''); b.type = 'button'; b.textContent = a.t;
    b.onclick = () => { ov.remove(); if (a.fn) a.fn(); };
    act.appendChild(b);
  }
  document.body.appendChild(ov);
  return ov;
}

// Портфель с шага 3: сколько бумаг можно купить на первый взнос по долям, с учётом комиссии.
function plan() {
  const p = window.IG && window.IG.ST && window.IG.ST.port;
  if (!p || !p.sel || !p.sel.length) return { error: 'Сначала отоберите бумаги и рассчитайте портфель на шаге 3.' };
  const { sel, shared, br } = p, tw = sel.reduce((a, x) => a + x.w, 0) || 1;
  const feeRate = (shared.feeRate || 0) + (shared.exchangeRate || 0) || ((br && br.brokerRate) || 0) + ((br && br.exchangeBond) || 0);
  const items = [], skipped = [];
  for (const x of sel) {
    const b = x.b, unit = b.face * b.pricePct / 100 + (b.accrued || 0), qty = Math.floor((shared.initial * (x.w / tw)) / (unit * (1 + feeRate)));
    if (qty > 0) items.push({ secid: b.secid, name: b.name, face: b.face, pricePct: b.pricePct, accrued: b.accrued || 0, qty }); else skipped.push(b.name);
  }
  if (!items.length) return { error: 'На первый взнос не хватает даже на одну бумагу: увеличьте сумму на шаге 3.' };
  return { items, skipped, feeRate, brokerId: br && br.id, brokerName: br && br.name };
}

function buyFlow() {
  const pl = plan();
  if (pl.error) return modal('Покупка облигаций', esc(pl.error), { good: false });
  const acc = accountFor(store.read(), { market: 'stocks', broker: pl.brokerId });
  if (!acc) return modal('Покупка облигаций', 'Брокер Мосбиржи не добавлен. Откройте «Кабинет», добавьте брокера и заведите на его счёт рубли.', { good: false });
  const costs = pl.items.map((it) => bondCost(it, pl.feeRate)), total = Math.round(costs.reduce((a, c) => a + c.total, 0) * 100) / 100, have = acc.cash.RUB || 0;
  const rows = pl.items.map((it, i) => `<tr><td>${esc(it.name)}</td><td>${it.qty}</td><td>${it.pricePct}%</td><td>${rub(costs[i].total)}</td></tr>`).join('');
  const short = total > have + 1e-9;
  const body = `<p>Счёт «${esc(acc.name)}»: доступно ${rub(have)}.</p><table style="width:100%;font-size:13px"><tr><th align="left">Бумага</th><th>Шт.</th><th>Цена</th><th>Сумма с НКД и комиссией</th></tr>${rows}</table>
    <p><b>Итого ${rub(total)}</b> (комиссия брокера и биржи ${rub(costs.reduce((a, c) => a + c.fee, 0))}, НКД ${rub(costs.reduce((a, c) => a + c.nkd, 0))}).</p>
    ${pl.skipped.length ? `<p class="hint">Не хватило на целую бумагу: ${esc(pl.skipped.join(', '))}.</p>` : ''}
    ${short ? `<p style="color:#A94841"><b>Не хватает ${rub(total - have)}.</b> Заведите рубли на счёт брокера в «Кабинете».</p>` : '<p class="hint">Купоны будут зачисляться на счёт в день выплаты за вычетом НДФЛ, погашение номинала тоже.</p>'}`;
  const actions = short ? [{ t: 'Закрыть', ghost: true }] : [{ t: 'Купить', fn: () => doBuy(acc, pl) }, { t: 'Отмена', ghost: true }];
  modal('Купить облигации?', body, { actions });
}

function doBuy(acc, pl) {
  const r = store.run((s) => buyBonds(s, acc.key, pl.items, { feeRate: pl.feeRate }), { opId: 'bondbuy-' + Date.now() });
  if (r.error) return modal('Покупка не проведена', esc(r.error), { good: false });
  try { play('deal'); } catch { /* звук выключен */ }
  const total = pl.items.reduce((a, it) => a + bondCost(it, pl.feeRate).total, 0);
  modal('Облигации куплены', `<p>Куплено ${pl.items.length} выпусков на ${rub(total)}. Деньги списаны со счёта «${esc(acc.name)}». Купоны и погашение будут зачисляться автоматически, отчёт и ближайшие выплаты в «Кабинете».</p>`);
  window.dispatchEvent(new Event('ig-ledger'));
  refreshBondData().then(sync);
}

// Данные для оценки и ближайших выплат: график выплат и цена по каждой бумаге на счетах, не чаще раза в 30 минут. Причина неудачи по каждой бумаге остаётся в bondState.errors.
export async function refreshBondData(force = false) {
  const s = store.read(), seen = new Set();
  await Promise.all(held(s).filter((h) => !seen.has(h.secid) && seen.add(h.secid)).map(async (h) => {
    const c = sched[h.secid];
    if (!force && c && Date.now() - c.at < TTL) return;
    const from = iso(Math.min(...h.pos.lots.map((l) => l.ts)));
    try { sched[h.secid] = { ...(await loadSched(h.secid, from)), at: Date.now() }; delete bondState.errors[h.secid]; } catch (e) { bondState.errors[h.secid] = String(e.message || e); }
    try { bondPx[h.secid] = await loadPrice(h.secid); delete bondState.errors[h.secid + ':price']; } catch (e) { bondState.errors[h.secid + ':price'] = String(e.message || e); }
  }));
}

// Зачисление наступивших выплат. Каждая выплата проводится один раз (постоянный номер операции). Выплаты, прошедшие раньше, чем заработала связь с биржей, зачисляются задним числом.
async function sync() {
  if (syncing || !store) return;
  syncing = true;
  const done = [], notes = [];
  try {
    await refreshBondData();
    const today = iso(Date.now());
    for (const h of held(store.read())) {
      const sc = sched[h.secid]; if (!sc) continue;
      for (const c of sc.coupons) if (c.date <= today && !(c.value > 0)) notes.push(`${h.pos.name}: размер купона за ${ru(c.date)} биржа ещё не опубликовала.`);
      const due = [...sc.coupons.map((c) => ({ ...c, kind: 'coupon' })), ...sc.amort.map((a) => ({ ...a, kind: 'amort' }))].filter((e) => e.value > 0 && e.date <= today).sort((a, b) => a.date.localeCompare(b.date));
      for (const e of due) {
        const r = store.run((s) => bondPayout(s, h.key, h.secid, { date: e.date, kind: e.kind, perUnit: e.value }, { ts: Math.min(Date.now(), Date.parse(e.date + 'T09:00:00Z')) }), { opId: `bp-${h.key}-${h.secid}-${e.kind}-${e.date}` });
        if (r.error) { if (r.skipped) notes.push(`${h.pos.name}: купон за ${ru(e.date)} не положен, бумага куплена позже чем за 2 дня до даты фиксации.`); continue; }
        done.push({ ...r, kind: e.kind, date: e.date });
        await sleep(1600);
      }
    }
  } finally { syncing = false; bondState.checkedAt = Date.now(); bondState.notes = [...new Set(notes)]; bondState.credited += done.length; }
  if (!done.length) return;
  window.dispatchEvent(new Event('ig-ledger'));
  const lines = done.map((d) => (d.kind === 'coupon' ? `Купон ${esc(d.name)} (${ru(d.date)}): +${rub(d.net)} после налога${d.tax > 0 ? `, налог ${rub(d.tax)}` : ''}.` : `${d.closed ? 'Погашение' : 'Амортизация'} ${esc(d.name)} (${ru(d.date)}): +${rub(d.gross)}.`));
  try { play('deal'); } catch { /* звук выключен */ }
  modal('Выплаты по облигациям зачислены', lines.map((l) => `<p>${l}</p>`).join('') + '<p class="hint">Деньги на счёте брокера.</p>');
  notify('Выплаты по облигациям', lines.join(' ').replace(/&[a-z]+;/g, ''), 'deal');
}

function status(b, E) {
  const ids = Object.keys(b.bonds || {}), loaded = ids.filter((k) => sched[k]).length;
  const bad = Object.entries(bondState.errors).filter(([k]) => !k.endsWith(':price') && (b.bonds || {})[k]);
  const at = bondState.checkedAt ? new Date(bondState.checkedAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'ещё не выполнялась';
  const nm = (k) => E((b.bonds[k] && b.bonds[k].name) || k);
  return `<p class="hint">Проверка выплат: ${E(at)}. График выплат загружен для ${loaded} из ${ids.length} бумаг.${bad.length ? ` <b class="bad">Не загрузился: ${bad.slice(0, 3).map(([k, m]) => nm(k) + ' (' + E(m) + ')').join('; ')}${bad.length > 3 ? ' и ещё ' + (bad.length - 3) : ''}. Пока график не загружен, купоны не зачисляются.</b>` : ''}${bondState.notes.length ? ' ' + bondState.notes.slice(0, 4).map(E).join(' ') : ''}</p><div class="row"><button class="mini bondSyncNow" type="button">Проверить выплаты сейчас</button></div>`;
}

function report(b, c) {
  const s = c.getState(), mine = bondHoldings(s, bondPx).filter((h) => h.key === b.key);
  if (!mine.length) return '';
  const { rub: R, sg, esc: E } = c.fmt, today = iso(Date.now()), to = iso(Date.now() + 365 * 864e5);
  const ops = s.ops.filter((o) => o.broker === b.name);
  const cp = ops.filter((o) => o.type === 'bondcoupon').reduce((a, o) => a + o.amount, 0), tx = ops.filter((o) => o.type === 'tax' && /с купона/.test(o.note || '')).reduce((a, o) => a - o.amount, 0);
  const events = Object.entries(b.bonds || {}).flatMap(([secid, pos]) => (sched[secid] ? buildEvents(sched[secid], pos.qty, { from: today, to, taxRate: 0.13, name: pos.name, secid }) : [])).sort((x, y) => x.date.localeCompare(y.date));
  const mt = monthTotals(events).slice(0, 4);
  return `<h3 style="margin-top:12px">Облигации</h3><div class="scroll"><table><tr><th>Бумага</th><th>Шт.</th><th>Номинал сейчас</th><th>Ср. цена</th><th>Стоит сейчас</th><th>Результат</th></tr>${mine.map((h) => `<tr><td>${E(h.name)}</td><td>${h.qty}</td><td>${R(h.faceNow)}</td><td>${R(h.avg)}</td><td>${R(h.value)}</td><td>${h.pnl != null ? sg(h.pnl) : '—'}</td></tr>`).join('')}</table></div>
  <p class="hint">Купоны получены: ${R(cp)} до налога, налог ${R(tx)}, на счёте ${R(cp - tx)}.</p>
  ${status(b, E)}
  ${events.length ? `<h3 style="margin-top:12px">Ближайшие выплаты</h3>${events.slice(0, 6).map((e) => `<div class="ce"><span><b>${e.date.split('-').reverse().join('.')}</b> ${E(e.name)}<br><small>${e.type === 'coupon' ? 'купон' : 'возврат номинала'} · ${e.qty} шт. × ${e.perUnit.toFixed(2)} ₽</small></span><span class="a">${R(e.net)}</span></div>`).join('')}
  ${mt.length ? `<p class="hint">По месяцам после налога: ${mt.map((m) => `${m.month}: ${R(m.couponNet + m.amort)}`).join('; ')}.</p>` : ''}` : '<p class="hint">График выплат загружается или будущих выплат нет.</p>'}`;
}

register({
  id: 'bonds',
  opLabels: { bondbuy: 'Покупка облигаций', bondcoupon: 'Купон по облигации', bondamort: 'Погашение или амортизация' },
  valueOf: (s) => bondValue(s, bondPx),
  brokerHtml: report,
  onOpen: (c) => { refreshBondData().then(() => { c.rerender(); sync().then(() => c.rerender()); }); },
  bind: (sec, c) => {
    sec.querySelectorAll('.bondSyncNow').forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true; btn.textContent = 'Проверяю…';
        try { await refreshBondData(true); await sync(); } finally { c.rerender(); }
      };
    });
  },
});

// Кнопка «Купить» рядом с «Сохранить в PDF»: в окне отчёта и в карточке шага 6.
function inject() {
  const mk = (id, anchor, cls) => {
    if (!anchor || $(id)) return;
    const b = document.createElement('button');
    b.id = id; b.type = 'button'; b.className = cls; b.textContent = 'Купить'; b.onclick = buyFlow;
    anchor.after(b);
  };
  mk('bondBuyRep', $('repPrint'), '');
  const g = $('repGo'); mk('bondBuyCard', g, 'btn');
}

if (typeof document !== 'undefined') {
  new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
  inject();
  setInterval(sync, TTL); setTimeout(sync, 8000);
  window.addEventListener('ig-ledger', () => { const s = store.read(); if (held(s).some((h) => !sched[h.secid])) refreshBondData(); });
}
