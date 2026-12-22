// Автоторговля внутри окна «Общий анализ»: одна галочка рядом с автопроверкой и все настройки в одном месте. Торговля виртуальная.
// Включение: проверка настроек и денег в кабинете, заморозка выделенной суммы на счёте брокера, запуск автопроверки и цикла раз в 15 минут (анализ и вход вместе).
// Выключение: выбор «закрыть всё по текущей цене» или «только остановить входы»; когда позиций нет, резерв возвращается в кабинет с итогом (прибыль или убыток).
// История: изменения настроек, включение, выключение и перезагрузки пишутся в журнал решений (cfg, run:*); при новом запуске закрытые сделки прошлого запуска уходят в архив, но не теряются.
// Плечо (только крипта): симуляция бессрочного контракта на изолированной марже (залог, ликвидация, фандинг), см. engine/simulator.js.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { createStore, idbBackend } from './store/simstore.js';
import { newAccount } from './engine/simulator.js';
import { analyzeHorizon, closedOnly } from './engine/analyzer.js';
import { horizonSpec } from './engine/horizons.js';
import { runCycle, closeAll } from './engine/autoloop.js';
import { loadCfg, saveCfg, validateCfg, toEngineCfg, TITLE, CURRENCY } from './engine/autocfg.js';
import { cachedFor } from './overview.js';
import { HZS, loadWatch, saveWatch } from './engine/watch.js';
import { notify } from './alerts.js';
import { store as cab } from './ledgerstore.js';
import { cabinetAccount, brokersOf, freezeFunds, thawFunds, frozenOf, resizeFreeze, CAB_LABEL } from './engine/cabinetlink.js';
import { lastLife } from './lifelog.js';
import { diffCfg, gapText, archivePositions, accSummary } from './engine/autohistory.js';
import { markPnl, totals } from './engine/autosize.js';
import { getSpec } from './engine/specs.js';

const EVERY = 15 * 60e3, CLS = ['crypto', 'moex'], RUNKEY = 'ig_autotrade_run', ALIVE = 'ig_autotrade_alive', SNAP = 'ig_autotrade_cfg_run', TAX_RATE = 0.13;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x));
const hm = (t) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const clsOf = (m) => (m === 'crypto' ? 'crypto' : 'moex');
const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
const SPEC_MARKET = { stock: 'stock', fund: 'fund', crypto: 'crypto' };
const lotOf = (c) => { const s = getSpec(SPEC_MARKET[c.market] || c.market, c.id); return s && s.lot > 0 ? s.lot : 0; };
const REASON = { stop: 'стоп', tp: 'тейк', stop_gap: 'стоп с гэпом', tp_gap: 'тейк с гэпом', time: 'по времени', manual_close: 'закрыто вручную', liquidation: 'ликвидация', liquidation_gap: 'ликвидация с гэпом' };
const marginOf = (p) => (p.margin > 0 ? p.margin : p.qty * p.entry);

let cfg = loadCfg(localStorage), run = null, fees = null, detOpen = false, evSeq = 0;
const stores = {};
const store = (cls) => (stores[cls] ||= createStore(idbBackend('investglass-sim-' + cls)));
const hold = (on) => import('./wakelock.js').then((m) => m.hold('autotrade', on)).catch(() => {});
const openOf = async (cls) => (await store(cls).listPositions()).filter((p) => p.status !== 'closed');
const beat = () => { try { localStorage.setItem(ALIVE, String(Date.now())); } catch { /* нет места */ } };
const activity = (message) => { if (!run) return; run.activity = message; const el = $('apActivity'); if (el) el.textContent = '▶ ' + message; };
const snapRun = () => { try { localStorage.setItem(SNAP, JSON.stringify(cfg)); } catch { /* нет места */ } };
const readSnap = () => { try { return loadCfg({ getItem: () => localStorage.getItem(SNAP) }); } catch { return null; } };

// Запись в журнал решений хранилища: остаётся после перезагрузки и попадает в «Весь журнал» и в выгрузку.
async function logEvent(classes, kind, text) {
  for (const c of classes) { try { await store(c).logDecision({ key: 'settings', kind, at: Date.now() + (evSeq++ % 1000) / 1000, text }); } catch { /* журнал недоступен */ } }
}

async function getFees() {
  if (fees) return fees;
  const j = await fetch('config/fees.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null), b0 = j && j.brokers && j.brokers[0];
  fees = { crypto: (j && j.crypto && j.crypto.okx && j.crypto.okx.spot && j.crypto.okx.spot.taker) || 0.001, moex: b0 ? b0.brokerRate + b0.exchangeStock : 0.001 };
  return fees;
}
function loadCandles(c, tf) {
  if (c.market === 'crypto') return NO_OKX.has(tf) ? Promise.reject(new Error('tf')) : okx.candles(c.id, tf, 300);
  if (NO_MOEX.has(tf)) return Promise.reject(new Error('tf'));
  if (c.market === 'fx') return moex.fx(c.id.replace('RUB', ''), tf).then((r) => r.candles);
  return moex.candles(c.id, tf);
}
function collect() {
  const seen = new Set(), list = [];
  let at = null;
  for (const hz of HZS) {
    const c = cachedFor(hz);
    if (!c) continue;
    at = at == null ? c.at : Math.min(at, c.at);
    for (const r of c.results) { const k = `${r.market}:${r.id}:${hz}`; if (!seen.has(k)) { seen.add(k); list.push({ market: r.market, id: r.id, name: r.name, hz }); } }
  }
  return { list, at };
}

// Один проход: позиции догоняются по свечам, кандидаты из последнего просмотра пересчитываются ядром и при «идеальном входе» открываются на выделенные деньги.
async function cycle() {
  if (!run || run.busy) return;
  const me = run, cache = new Map();
  me.busy = true; me.activity = 'Запускаю проход: готовлю рынки и проверяю открытые позиции…'; paint();
  try {
    const f = await getFees(), { list, at } = collect(), accounts = {};
    me.scanAt = at;
    for (const cls of CLS) if (cfg[cls].on) accounts[cls] = { store: store(cls), enabled: true, cfg: { ...toEngineCfg(cfg, cls, f[cls]), sizing: 'slots' } };
    const analyze = async (c) => {
      const spec = horizonSpec(c.market, c.hz), byTf = {};
      for (const tf of spec.tfs) { try { activity(`Загружаю свечи ${c.name || c.id} — таймфрейм ${tf}…`); byTf[tf] = await loadCandles(c, tf); } catch { /* таймфрейма нет: ядро отметит ограничение данных */ } }
      cache.set(c, byTf);
      activity(`Сравниваю индикаторы ${c.name || c.id} на горизонте ${c.hz}…`);
      return analyzeHorizon({ market: c.market, id: c.id, byTf, hz: c.hz, now: Date.now(), fee: f[clsOf(c.market)] });
    };
    const priceOf = async (c, an) => {
      const byTf = cache.get(c) || {}, r = an.spec.roles, cs = (byTf[r.entry] && byTf[r.entry].length ? byTf[r.entry] : byTf[r.primary]) || [];
      return cs.length ? cs[cs.length - 1].c : NaN;
    };
    const marks = (me.marks ||= new Map());
    const loadTrack = async (p) => { const cs = closedOnly(await loadCandles({ market: p.market, id: p.symbol }, p.tf), p.tf, Date.now()).candles; if (cs && cs.length) marks.set(p.id, { price: cs[cs.length - 1].c, t: cs[cs.length - 1].t }); return cs; };
    const out = await runCycle({ now: Date.now(), accounts, candidates: list, analyze, priceOf, loadTrack, lotOf, memo: me.memo, maxCandidates: 40, maxNew: 5, onProgress: (p) => activity(p.text) });
    for (const s of out.skipped.filter((x) => ['cash_below_min', 'no_budget', 'size_below_min', 'lot_above_max'].includes(x.reason)).slice(0, 2)) notify('Автоторговля: не хватает выделенных денег', `${s.id}: ${s.text}`, 'reversal');
    for (const o of out.opened) notify('Автоторговля: вход', `${o.id} ${o.dir === 'long' ? 'Long' : 'Short'}: в сделку ${nf(o.qty * o.entry)} по ${nf(o.entry, 6)} (виртуально)`, 'deal');
    for (const e of out.events) if (REASON[e.type]) notify('Автоторговля: выход', `${e.id.split(':')[1] || e.id}: ${REASON[e.type]}`, e.type.startsWith('tp') ? 'deal' : 'reversal');
    me.last = { at: Date.now(), candidates: list.length, checked: out.checked, opened: out.opened.length, closed: out.events.filter((e) => REASON[e.type]).length, errors: out.errors };
  } catch (e) { me.last = { at: Date.now(), candidates: 0, checked: 0, opened: 0, closed: 0, errors: [e.message] }; }
  me.busy = false; me.activity = me.last.errors.length ? `Проход завершён с ошибками: ${me.last.errors.slice(0, 2).join('; ')}` : `Проход завершён: кандидатов ${me.last.candidates}, проверено ${me.last.checked}, открыто ${me.last.opened}, закрыто ${me.last.closed}.`; activity(me.activity); beat();
  if (run === me) { me.next = Date.now() + (me.last.candidates === 0 ? 60e3 : EVERY); clearTimeout(me.timer); me.timer = setTimeout(cycle, Math.max(1000, me.next - Date.now())); }
  paint();
}

const lastPrice = async (p) => { const cs = await loadCandles({ market: p.market, id: p.symbol }, p.tf); return cs && cs.length ? cs[cs.length - 1].c : NaN; };
const say = (t) => alert(t);

// Автопроверка горизонтов нужна торговле для свежих кандидатов: включается при запуске и при продолжении после перезагрузки.
function armWatch() {
  const w = loadWatch(localStorage);
  if (!HZS.some((k) => w[k])) { for (const k of HZS) w[k] = true; saveWatch(localStorage, w); }
  for (const k of HZS) if (w[k]) window.dispatchEvent(new CustomEvent('ig-watch', { detail: { key: k, on: true } }));
}

// Включение: проверки, заморозка денег в кабинете, автопроверка и цикл. Повторный вызов при уже работающей торговле ничего не запускает второй раз.
async function startAuto() {
  if (run) return true;
  readInputs();
  const v = validateCfg(cfg);
  if (!v.ok) { say('Автоторговля не запущена:\n' + v.errors.join('\n')); return false; }
  const st = cab.read();
  for (const c of v.active) {
    const ca = cabinetAccount(st, c, cfg[c].brokerId), fz = frozenOf(st, c);
    if (!ca && !fz) { say(`${TITLE[c]}: ${c === 'crypto' ? 'брокер по крипте' : 'брокер Мосбиржи'} не добавлен в «Кабинете». Добавьте его и пополните счёт.`); return false; }
    if (!fz) {
      if ((await openOf(c)).length) { say(`${TITLE[c]}: есть открытые позиции без резерва (после прошлой версии). Закройте их выключением с закрытием и включите заново.`); return false; }
      if (cfg[c].budget > ca.cash + 1e-9) { say(`${TITLE[c]}: на счёте «${ca.name}» в кабинете свободно ${nf(ca.cash)} ${CAB_LABEL[ca.cur]}. Выделить можно не больше этой суммы.`); return false; }
    }
  }
  const lines = v.active.map((c) => `${TITLE[c]}: ${frozenOf(st, c) ? 'резерв уже заморожен' : nf(cfg[c].budget) + ' ' + CURRENCY[c] + ' будет заморожено в кабинете'}, вход от ${nf(cfg[c].min)} до ${cfg[c].max > 0 ? nf(cfg[c].max) : 'без ограничения'}, ${c === 'crypto' && cfg[c].lev > 1 ? 'плечо ×' + cfg[c].lev + ' (залог ' + nf(100 / cfg[c].lev) + ' % от объёма, можно потерять весь залог)' : 'без плеча'}, не более ${cfg[c].maxOpen} позиций`);
  if (!confirm(`Включить виртуальную автоторговлю?\n\n${lines.join('\n')}\nНаправления: ${[cfg.allowLong ? 'Long' : '', cfg.allowShort ? 'Short' : ''].filter(Boolean).join(' и ')}${cfg.strongOnly ? ', только сильные сигналы' : ''}\n\nЗамороженные деньги нельзя потратить в других разделах, пока автоторговля не выключена. Ордера на биржи не отправляются.`)) return false;
  for (const c of v.active) {
    if (frozenOf(cab.read(), c)) continue;
    const fr = freezeFunds(cab, c, cfg[c].brokerId, cfg[c].budget);
    if (!fr.ok) { say(fr.text); return false; }
    // Прошлый счёт и закрытые сделки не стираются: счёт в журнале, сделки помечаются архивными и остаются в хранилище и в выгрузке.
    const old = await store(c).getAccount(), arch = archivePositions(await store(c).listPositions());
    await store(c).backend.batch([...arch.map((p) => ({ op: 'put', store: 'positions', value: p })), { op: 'put', store: 'accounts', value: newAccount(cfg[c].budget, { currency: CURRENCY[c] }) }]);
    await logEvent([c], 'run:on', `Включена: выделено ${nf(cfg[c].budget)} ${CURRENCY[c]}, риск ${nf(cfg[c].risk)} %, не более ${cfg[c].maxOpen} позиций. Прошлый счёт (${accSummary(old, CURRENCY[c])}) и ${arch.length} закрытых сделок сохранены в архиве.`);
  }
  armWatch();
  run = { timer: null, busy: false, memo: new Map(), last: null, next: Date.now(), scanAt: null };
  try { localStorage.setItem(RUNKEY, '1'); } catch { /* нет места */ }
  snapRun(); beat();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { /* не поддерживается */ }
  hold(true); cycle();
  return true;
}

// Выключение: по желанию закрыть позиции; когда их нет, резерв возвращается в кабинет с итогом.
async function stopAuto() {
  const me = run;
  if (!me) return;
  let open = 0;
  for (const c of CLS) open += (await openOf(c)).length;
  const close = open > 0 && confirm(`Открытых виртуальных позиций: ${open}.\n\nОК: закрыть их все по текущей цене и вернуть деньги в кабинет.\nОтмена: только остановить новые входы; позиции и резерв останутся, пока вы их не закроете.`);
  if (run !== me) return;
  clearTimeout(me.timer); run = null; hold(false);
  try { localStorage.removeItem(RUNKEY); } catch { /* нет доступа */ }
  const msg = await settleAll(close);
  await logEvent(CLS.filter((c) => cfg[c].on), 'run:off', msg.join('. ') || (open ? `Выключена: новые входы остановлены, открытых позиций ${open} остались` : 'Выключена'));
  notify('Автоторговля выключена', msg.join('. ') || 'Новые входы выключены. Открытые позиции остались и не отслеживаются до следующего включения.', 'deal');
}

// Закрытие позиций (по желанию) и возврат замороженных денег в кабинет, когда позиций не осталось.
async function settleAll(close) {
  const msg = [];
  for (const c of CLS) {
    if (close) { const r = await closeAll(store(c), lastPrice); if (r.closed.length || r.failed.length) msg.push(`${TITLE[c]}: закрыто ${r.closed.length}${r.failed.length ? ', не удалось ' + r.failed.length : ''}`); }
    if (frozenOf(cab.read(), c) && !(await openOf(c)).length) {
      const acc = await store(c).getAccount();
      if (acc) { const t = thawFunds(cab, c, acc.cash); if (t.ok) msg.push(`${TITLE[c]}: в кабинет возвращено ${nf(acc.cash)} ${CURRENCY[c]} (итог ${sg(acc.cash - acc.budget)})`); else msg.push(t.text); }
    }
  }
  return msg;
}

// Кнопка при выключенной автоторговле: закрыть всё и вернуть резерв, чтобы не оставаться с замороженными деньгами.
async function releaseAll() {
  let open = 0;
  for (const c of CLS) open += (await openOf(c)).length;
  if (!confirm(open ? `Закрыть ${open} открытых виртуальных позиций по текущей цене и вернуть деньги в кабинет?` : 'Вернуть замороженные деньги в кабинет?')) return;
  const msg = await settleAll(open > 0);
  await logEvent(CLS.filter((c) => cfg[c].on), 'run:off', 'Деньги возвращены: ' + (msg.join('. ') || 'замороженных денег не было'));
  notify('Автоторговля: деньги возвращены', msg.join('. ') || 'Замороженных денег не было.', 'deal');
}

// Изменение выделенной суммы на ходу: увеличить можно на свободные деньги кабинета, уменьшить на свободные для входов (вложенное в позиции остаётся).
async function resizeBudget(c, v) {
  const el = $('apBud_' + c), acc = await store(c).getAccount(), ca = cabinetAccount(cab.read(), c, cfg[c].brokerId);
  const back = () => { if (el && acc) el.value = acc.budget; };
  if (!acc || !(v > 0)) { say('Выделенная сумма должна быть больше нуля.'); back(); return; }
  const delta = v - acc.budget;
  if (Math.abs(delta) < 1e-9) return;
  if (delta > 0 && ca && delta > ca.cash + 1e-9) { say(`${TITLE[c]}: в кабинете свободно ${nf(ca.cash)} ${CAB_LABEL[ca.cur]}. Увеличить можно не больше чем на эту сумму.`); back(); return; }
  if (delta < 0 && -delta > acc.cash + 1e-9) { say(`${TITLE[c]}: уменьшить можно не больше чем на ${nf(acc.cash)}: это деньги, свободные для входов, остальное вложено в открытые позиции.`); back(); return; }
  const r = resizeFreeze(cab, c, delta);
  if (!r.ok) { say(r.text); back(); return; }
  await store(c).backend.batch([{ op: 'put', store: 'accounts', value: { ...acc, budget: acc.budget + delta, cash: acc.cash + delta } }]);
  cfg[c].budget = v;
  await logEvent([c], 'cfg', `${TITLE[c]}: выделено ${nf(acc.budget)} → ${nf(v)} ${CURRENCY[c]}`);
  snapRun();
}

// После перезагрузки страницы (iOS выгружает вкладки) торговля возобновляется сама, пока галочку не выключат: резерв, позиции и история сохранены, свечи за перерыв обрабатываются по порядку.
// Если продолжить нельзя, причина показывается и пишется в журнал, а не пропадает молча. Панель перерисовывается, чтобы галочка показывала реальное состояние.
async function resume() {
  if (run || localStorage.getItem(RUNKEY) !== '1') return;
  let v = validateCfg(cfg);
  if (!v.ok) { const s = readSnap(); const vs = s && validateCfg(s); if (vs && vs.ok) { cfg = s; saveCfg(localStorage, cfg); v = vs; } }
  const stop = async (why) => {
    try { localStorage.removeItem(RUNKEY); } catch { /* нет доступа */ }
    await logEvent(CLS.filter((c) => cfg[c].on), 'run:off', 'Не продолжена после перезагрузки: ' + why);
    notify('Автоторговля не продолжена', why + ' История и позиции сохранены, включите автоторговлю заново.', 'reversal');
    { const b = $('apBox'); if (b) build(b); else paint(); }
  };
  if (!v.ok) return stop('настройки не проходят проверку (' + v.errors[0] + ').');
  try {
    for (const c of v.active) if (!(await store(c).getAccount()) || !frozenOf(cab.read(), c)) return stop('не найден резерв или счёт автоторговли.');
  } catch {
    resume.n = (resume.n || 0) + 1;
    if (resume.n < 4) setTimeout(resume, 10000);
    else stop('хранилище браузера не открылось.');
    return;
  }
  const alive = +localStorage.getItem(ALIVE) || 0, gap = alive ? Date.now() - alive : 0;
  run = { timer: null, busy: false, memo: new Map(), last: null, next: Date.now(), scanAt: null };
  armWatch(); snapRun(); hold(true); beat(); cycle();
  { const b = $('apBox'); if (b) build(b); else paint(); }
  const t = gap > 120e3 ? `Страница не работала ${gapText(gap)}. Позиции догоняются по свечам за это время: стопы и тейки учтены.` : 'Страница перезагрузилась, торговля продолжена.';
  await logEvent(v.active, 'run:resume', t);
  notify('Автоторговля продолжена', t + ' Резерв, позиции и история сохранены.', 'deal');
}

// Настройки читаются из полей. Пока автоторговля работает, неверное значение не применяется (иначе после перезагрузки торговля не смогла бы продолжиться); каждое применённое изменение пишется в журнал.
function readInputs() {
  const num = (id) => { const e = $(id), v = e ? parseFloat(String(e.value).replace(',', '.')) : NaN; return Number.isFinite(v) ? v : 0; };
  if (!$('apOn_crypto') || !$('apOn_moex')) return;
  const prev = JSON.parse(JSON.stringify(cfg)), next = JSON.parse(JSON.stringify(cfg));
  for (const c of CLS) next[c] = { on: $('apOn_' + c).checked, budget: num('apBud_' + c), min: num('apMin_' + c), max: num('apMax_' + c), risk: num('apRisk_' + c), maxOpen: Math.round(num('apMo_' + c)), lev: c === 'crypto' ? Math.max(1, Math.round(num('apLev_crypto')) || 1) : 1, brokerId: ($('apBr_' + c) && $('apBr_' + c).value) || '' };
  next.allowLong = $('apLong').checked; next.allowShort = $('apShort').checked; next.strongOnly = $('apStrong').checked; next.minStrength = num('apStr');
  if (run) {
    const v = validateCfg(next);
    if (!v.ok) { say('Изменение не применено, автоторговля продолжает работать по прежним настройкам:\n' + v.errors.join('\n')); const b = $('apBox'); if (b) build(b); return; }
  }
  cfg = next; saveCfg(localStorage, cfg);
  if (run) {
    snapRun();
    const act = CLS.filter((c) => cfg[c].on);
    for (const d of diffCfg(prev, next)) logEvent(d.cls ? [d.cls] : act, 'cfg', d.text);
  }
}

const fld = (id, label, val, locked, step = 'any') => `<label style="display:flex;flex-direction:column;font-size:12px;gap:2px">${label}<input id="${id}" type="number" inputmode="decimal" step="${step}" min="0" value="${val || val === 0 ? esc(val) : ''}" style="width:104px"${locked ? ' disabled' : ''}></label>`;
function block(c) {
  const a = cfg[c], bs = brokersOf(cab.read(), c), lock = !!run || !!frozenOf(cab.read(), c), none = false;
  const pick = c === 'moex' ? `<label style="display:flex;flex-direction:column;font-size:12px;gap:2px">Брокер<select id="apBr_moex"${lock ? ' disabled' : ''}>${bs.length ? bs.map((b) => `<option value="${esc(b.brokerId)}"${b.brokerId === a.brokerId ? ' selected' : ''}>${esc(b.name)}</option>`).join('') : '<option value="">нет брокеров</option>'}</select></label>` : '';
  return `<fieldset style="border:1px solid var(--field-b);border-radius:12px;margin:6px 0;padding:8px"><legend><label class="chk"><input type="checkbox" id="apOn_${c}"${a.on ? ' checked' : ''}${lock ? ' disabled' : ''}> <b>${TITLE[c]}</b> (${CURRENCY[c]})</label></legend>
  <div style="display:flex;flex-wrap:wrap;gap:8px">${pick}${fld('apBud_' + c, 'Выделить', a.budget, none)}${fld('apMin_' + c, 'Сумма входа от', a.min, none)}${fld('apMax_' + c, 'до (0: без предела)', a.max, none)}${fld('apRisk_' + c, 'Риск для R, % (на сумму не влияет)', a.risk, none)}${fld('apMo_' + c, 'Макс. позиций', a.maxOpen, none, 1)}${c === 'crypto' ? fld('apLev_crypto', 'Плечо ×', a.lev, none, 1) : ''}</div>
  <div id="apCab_${c}" class="hint" style="margin-top:4px"></div></fieldset>`;
}

function build(box) {
  box.innerHTML = `<div class="note" style="background:var(--kpi);color:var(--txt)"><label class="chk" style="margin:0"><input type="checkbox" id="apGo"${run ? ' checked' : ''}> <b>Автоторговля</b> (виртуальная)</label>
  <span class="hint" id="apState"></span>
  <div id="apActivity" role="status" aria-live="polite" style="margin:7px 0;padding:7px 9px;border-left:3px solid var(--accent,var(--field-b));background:var(--bg2,var(--kpi));border-radius:5px;font-size:13px;line-height:1.4;min-height:18px;overflow-wrap:anywhere">Автоторговля выключена.</div>
  <div id="apAcc" style="margin-top:6px"></div>
  <details id="apDet"${detOpen ? ' open' : ''}><summary><b>Настройки автоторговли</b></summary>
  ${block('crypto')}${block('moex')}
  <div style="display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;margin:6px 0"><label class="chk"><input type="checkbox" id="apLong"${cfg.allowLong ? ' checked' : ''}> Long</label><label class="chk"><input type="checkbox" id="apShort"${cfg.allowShort ? ' checked' : ''}> Short</label><label class="chk"><input type="checkbox" id="apStrong"${cfg.strongOnly ? ' checked' : ''}> Только сильные</label>${fld('apStr', 'Мин. сила, 0–100', cfg.minStrength, false, 1)}</div>
  <p class="hint">Выделенная сумма замораживается в кабинете; её можно менять и во время работы: увеличить на свободные деньги кабинета, уменьшить на свободные для входов. Сумма каждой сделки: свободные деньги делятся на свободные места («Макс. позиций»), результат ограничивается диапазоном «от — до», покупается целое число лотов; если лот дороже доли, берётся один лот и вход не пропускается. Плечо (только крипта) работает как бессрочный контракт на бирже с изолированной маржой: залог = объём / плечо, комиссия берётся с объёма, при ликвидации теряется весь залог, каждые 8 часов начисляется фандинг. Остальные настройки применяются со следующего прохода, а каждое изменение записывается в журнал. Если страница закрылась или перезагрузилась, торговля продолжится сама при следующем открытии: позиции, резерв и история сохранены, свечи за перерыв обрабатываются по порядку. Пока страница закрыта, она не работает.</p></details>
  <div id="apPos"></div><div id="apLog"></div>
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><button class="mini" id="apRel" hidden>Закрыть позиции и вернуть деньги в кабинет</button><button class="mini" id="apAll">Весь журнал</button><button class="mini" id="apDl">Скачать копию (JSON)</button></div><div id="apFull"></div></div>`;
  $('apDet').ontoggle = (e) => { detOpen = e.target.open; };
  box.onchange = async (e) => {
    const id = e.target.id, m = /^apBud_(crypto|moex)$/.exec(id);
    if (id === 'apGo') return;
    if (m && frozenOf(cab.read(), m[1])) { await resizeBudget(m[1], parseFloat(String(e.target.value).replace(',', '.'))); readInputs(); paint(); return; }
    readInputs();
  };
  $('apGo').onchange = async (e) => {
    const on = e.target.checked, ok = on ? await startAuto() : (await stopAuto(), true);
    if (on && !ok) e.target.checked = false;
    build(box);
  };
  $('apRel').onclick = () => releaseAll().then(() => build(box)).catch((e) => alert('Не удалось: ' + e.message));
  $('apAll').onclick = showAll; $('apDl').onclick = () => download().catch((e) => alert('Не удалось скачать: ' + e.message));
  paint();
}

// Деньги по каждому счёту: брокер из кабинета, заморожено, выделено, лимит сейчас, куплено за всё время, в сделках (залог и объём), свободно, комиссии, заработано; открытые позиции с временем, плюсом или минусом и ценой ликвидации.
async function paint() {
  const box = $('apBox');
  if (!box) return;
  const st = $('apState'), l = run && run.last, w = loadWatch(localStorage);
  if (st) st.textContent = run ? ` Работает: ${run.busy ? 'идёт проход…' : 'следующий проход в ' + hm(run.next)}. ${run.scanAt ? 'Кандидаты от ' + hm(run.scanAt) + '.' : 'Нет результатов просмотра: подождите автопроверку или нажмите «Просканировать заново».'}${l ? ` Последний проход ${hm(l.at)}: кандидатов ${l.candidates}, проверено ${l.checked}, открыто ${l.opened}, закрыто ${l.closed}${l.errors.length ? '; ошибки: ' + esc(l.errors.slice(0, 2).join('; ')) : ''}.` : ''}` : ' Выключена.';
  const activityEl = $('apActivity'); if (activityEl) activityEl.textContent = run ? '▶ ' + (run.activity || (run.busy ? 'Выполняется анализ…' : 'Ожидание следующего прохода.')) : 'Автоторговля выключена.';
  const lf = lastLife ? ` Последний перезапуск страницы ${hm(lastLife.at)}: ${lastLife.why}.` : '';
  let accHtml = '', posHtml = '', logHtml = '', anyFrozen = false;
  for (const c of CLS) {
    try {
      const s = store(c), ca = cabinetAccount(cab.read(), c, cfg[c].brokerId), fz = frozenOf(cab.read(), c), acc = await s.getAccount(), open = await openOf(c), all = await s.listPositions(), tot = totals(all), mk = (run && run.marks) || new Map();
      const el = $('apCab_' + c);
      if (el) el.textContent = ca ? `Кабинет, «${ca.name}»: вам доступно ${nf(ca.cash)} ${CAB_LABEL[ca.cur]}${fz ? `; заморожено ${nf(fz.margin)}` : ''}. Выделить можно не больше доступной суммы.` : `Кабинет: ${c === 'crypto' ? 'брокер по крипте' : 'брокер Мосбиржи'} не добавлен.`;
      if (fz) anyFrozen = true;
      if (fz && acc) {
        const invested = open.reduce((a, p) => a + marginOf(p), 0), volume = open.reduce((a, p) => a + p.qty * p.entry, 0), limit = acc.cash + invested, tax = c === 'moex' ? Math.max(0, acc.realized) * TAX_RATE : 0, cur = CURRENCY[c];
        const unreal = open.reduce((a, p) => { const m = markPnl(p, mk.get(p.id) && mk.get(p.id).price); return a + (m ? m.abs : 0); }, 0), total = acc.realized + unreal;
        accHtml += `<div class="hint"><b>${TITLE[c]}</b>, брокер в кабинете «${esc(fz.name)}»: заморожено ${nf(fz.margin)} ${cur}${ca ? `, вам доступно ${nf(ca.cash)}` : ''}.<br>Выделено ${nf(acc.budget)} ${cur}, лимит сейчас <b>${nf(limit)}</b>. Куплено за всё время ${nf(tot.bought)} (${tot.count} сделок), сейчас в сделках ${nf(invested)}${volume > invested + 0.005 ? ' залога, объём позиций ' + nf(volume) : ''} (${open.length} из ${cfg[c].maxOpen} мест), осталось свободно <b>${nf(acc.cash)}</b>.<br>Комиссии −${nf(acc.fees)}; заработано по закрытым <b class="${acc.realized >= 0 ? 'good' : 'bad'}">${sg(acc.realized)}</b>${open.length ? `, по открытым сейчас <b class="${unreal >= 0 ? 'good' : 'bad'}">${sg(unreal)}</b>, всего <b class="${total >= 0 ? 'good' : 'bad'}">${sg(total)}</b>` : ''} ${cur}${tax ? `; налог по модели −${nf(tax)}` : ''}.</div>`;
      }
      if (open.length) posHtml += `<h4 style="margin:8px 0 4px">${TITLE[c]}: открытые автоматические сделки</h4><div class="scroll"><table><tr><th>Актив</th><th>Напр.</th><th>Открыта</th><th>Вход</th><th>В сделке</th><th>Сейчас</th><th>Плюс или минус</th><th>Стоп</th><th>Тейк</th><th>Ликвидация</th><th></th></tr>${open.map((p) => { const mm = mk.get(p.id), m = markPnl(p, mm && mm.price), cl = m ? (m.abs >= 0 ? 'good' : 'bad') : ''; return `<tr><td>${esc(p.name)} <span class="tag">авто</span></td><td>${p.dir === 'long' ? 'Long' : 'Short'}${p.lev > 1 ? ' ×' + p.lev : ''}</td><td>${new Date((p.openedAt || p.fillT || 0) * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td><td>${nf(p.entry, 6)}</td><td>${nf(marginOf(p))} ${CURRENCY[c]}${p.lev > 1 ? ' <small>объём ' + nf(p.qty * p.entry) + '</small>' : ''}</td><td>${mm ? nf(mm.price, 6) : '—'}</td><td>${m ? `<b class="${cl}">${sg(m.abs)}</b> <small>${m.pct == null ? '' : sg(m.pct) + ' %'}</small>` : '—'}</td><td>${nf(p.stop, 6)}</td><td>${nf(p.tp, 6)}</td><td>${p.liq ? nf(p.liq, 6) + ' <small>' + sg((p.liq / p.entry - 1) * 100) + ' %</small>' + (p.liqBeforeStop ? ' <b class="bad">раньше стопа</b>' : '') : '—'}</td><td>${p.status === 'review' ? 'проверить' : ''}</td></tr>`; }).join('')}</table></div>`;
      const ds = await s.listDecisions(8);
      if (ds.length) logHtml += `<div class="hint" style="margin-top:6px"><b>${TITLE[c]}, последние решения:</b><br>${ds.map((d) => `${hm(d.at)} ${esc(kind(d))} ${esc(String(d.key || '').split(':')[1] || '')} ${esc(detail(d))}`).join('<br>')}</div>`;
    } catch { /* хранилище недоступно */ }
  }
  if ($('apAcc')) $('apAcc').innerHTML = (accHtml || '<div class="hint">Деньги не заморожены. Выделите сумму в настройках и включите автоторговлю.</div>') + (lf ? `<div class="hint">${esc(lf)}</div>` : '') + (run && !HZS.some((k) => w[k]) ? '<div class="hint">Отметьте горизонты автопроверки выше: без них новые кандидаты не появятся.</div>' : '');
  if ($('apRel')) $('apRel').hidden = !!run || !anyFrozen;
  if ($('apPos')) $('apPos').innerHTML = posHtml;
  if ($('apLog')) $('apLog').innerHTML = logHtml;
}
const kind = (d) => (d.kind === 'open' ? 'ВХОД (авто)' : d.kind === 'cfg' ? 'НАСТРОЙКИ' : String(d.kind).startsWith('run:') ? 'АВТОТОРГОВЛЯ' : String(d.kind).startsWith('close:') ? 'ВЫХОД ' + (REASON[String(d.kind).slice(6)] || '') : String(d.kind).replace('skip:', 'пропуск: '));
const detail = (d) => (d.text ? d.text : typeof d.net === 'number' ? `итог ${sg(d.net)}` : d.verdict ? `${d.verdict}, сила ${d.strength}, цена ${nf(d.price, 6)}` : '');

async function showAll() {
  const box = $('apFull');
  if (!box) return;
  box.textContent = 'Загрузка…';
  let html = '';
  for (const c of CLS) {
    try {
      const ds = await store(c).listDecisions(500);
      html += `<h4 style="margin:8px 0 4px">${TITLE[c]}: журнал (${ds.length}, не более 500)</h4>` + (ds.length ? `<div class="scroll"><table><tr><th>Время</th><th>Тип</th><th>Актив</th><th>Подробности</th></tr>${ds.map((d) => `<tr><td>${new Date(d.at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${esc(kind(d))}</td><td>${esc(String(d.key || '').split(':')[1] || '')}</td><td>${esc(detail(d))}</td></tr>`).join('')}</table></div>` : '<p class="hint">Записей нет</p>');
    } catch (e) { html += `<p class="hint">${esc(e.message)}</p>`; }
  }
  box.innerHTML = html;
}
async function download() {
  const out = { exportedAt: Date.now(), crypto: await store('crypto').exportAll(), moex: await store('moex').exportAll() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = `autotrade-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Панель встраивается в окно «Общий анализ» сразу после блока галочек автопроверки и перерисовывается вместе с окном.
function inject() {
  const w = $('ogW');
  if (!w || $('apBox')) return;
  const box = document.createElement('div');
  box.id = 'apBox';
  w.insertAdjacentElement('afterend', box);
  build(box);
}

if (typeof document !== 'undefined') {
  new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('ig-ledger', () => paint());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (run) beat(); return; }
    if (!run) resume();
    else if (!run.busy && Date.now() >= run.next) cycle();
  });
  window.addEventListener('pageshow', () => { if (!run) resume(); });
  window.addEventListener('pagehide', () => { if (run) beat(); });
  setInterval(() => { if (run) beat(); }, 30000);
  setTimeout(resume, 4000);
  inject();
}
