// Интерфейс и склейка автоторговли (виртуальной): кнопка «Автоторговля» в шапке, окно настроек, цикл раз в 15 минут.
// Деньги не настоящие, ордера на биржи не отправляются. Работает только пока страница открыта; после перезагрузки разрешение нужно дать заново.
// Кандидаты берутся из последнего просмотра «Общего анализа» (в памяти страницы или восстановленного из IndexedDB), каждый пересчитывается ядром по свежим свечам.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { createStore, idbBackend } from './store/simstore.js';
import { analyzeHorizon, closedOnly } from './engine/analyzer.js';
import { horizonSpec, groupOf } from './engine/horizons.js';
import { runCycle, closeAll } from './engine/autoloop.js';
import { loadCfg, saveCfg, validateCfg, toEngineCfg, applyBudget, TITLE, CURRENCY } from './engine/autocfg.js';
import { cachedFor } from './overview.js';
import { HZS } from './engine/watch.js';
import { notify } from './alerts.js';

const EVERY = 15 * 60e3, CLS = ['crypto', 'moex'];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const hm = (t) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const clsOf = (market) => (market === 'crypto' ? 'crypto' : 'moex');
const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
const REASON = { stop: 'стоп', tp: 'тейк', stop_gap: 'стоп с гэпом', tp_gap: 'тейк с гэпом', time: 'по времени', manual_close: 'закрыто вручную' };

let cfg = loadCfg(localStorage), run = null, fees = null;
const stores = {};
const store = (cls) => (stores[cls] ||= createStore(idbBackend('investglass-sim-' + cls)));
const hold = (on) => import('./wakelock.js').then((m) => m.hold('autotrade', on)).catch(() => {});

async function getFees() {
  if (fees) return fees;
  const j = await fetch('config/fees.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null), b0 = j && j.brokers && j.brokers[0];
  fees = { crypto: (j && j.crypto && j.crypto.okx && j.crypto.okx.spot && j.crypto.okx.spot.taker) || 0.001, moex: b0 ? b0.brokerRate + b0.exchangeStock : 0.001 };
  return fees;
}

// Свечи актива: как в «Общем анализе» (OKX для крипты, Мосбиржа для остального).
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

async function cycle() {
  if (!run || run.busy) return;
  const me = run;
  me.busy = true; paint();
  const cache = new Map();
  try {
    const f = await getFees(), { list, at } = collect(), accounts = {};
    me.scanAt = at;
    for (const cls of CLS) if (cfg[cls].on) accounts[cls] = { store: store(cls), enabled: true, cfg: toEngineCfg(cfg, cls, f[cls]) };
    const analyze = async (c) => {
      const spec = horizonSpec(c.market, c.hz), byTf = {};
      for (const tf of spec.tfs) { try { byTf[tf] = await loadCandles(c, tf); } catch { /* таймфрейма нет: ядро отметит ограничение данных */ } }
      cache.set(c, byTf);
      return analyzeHorizon({ market: c.market, id: c.id, byTf, hz: c.hz, now: Date.now(), fee: f[clsOf(c.market)] });
    };
    const priceOf = async (c, an) => {
      const byTf = cache.get(c) || {}, r = an.spec.roles, cs = (byTf[r.entry] && byTf[r.entry].length ? byTf[r.entry] : byTf[r.primary]) || [];
      return cs.length ? cs[cs.length - 1].c : NaN;
    };
    const loadTrack = async (p) => closedOnly(await loadCandles({ market: p.market, id: p.symbol }, p.tf), p.tf, Date.now()).candles;
    const out = await runCycle({ now: Date.now(), accounts, candidates: list, analyze, priceOf, loadTrack, memo: me.memo, maxCandidates: 40, maxNew: 5 });
    for (const o of out.opened) notify('Автоторговля: вход', `${o.id} ${o.dir === 'long' ? 'Long' : 'Short'}, ${nf(o.qty * o.entry)} по ${nf(o.entry, 6)} (виртуально)`, 'deal');
    for (const e of out.events) if (REASON[e.type]) notify('Автоторговля: выход', `${e.id.split(':')[1] || e.id}: ${REASON[e.type]}`, e.type.startsWith('tp') ? 'deal' : 'reversal');
    me.last = { at: Date.now(), candidates: list.length, checked: out.checked, opened: out.opened.length, closed: out.events.filter((e) => REASON[e.type]).length, errors: out.errors };
  } catch (e) { me.last = { at: Date.now(), candidates: 0, checked: 0, opened: 0, closed: 0, errors: [e.message] }; }
  me.busy = false;
  if (run === me) { me.next = Date.now() + EVERY; clearTimeout(me.timer); me.timer = setTimeout(cycle, EVERY); }
  paint();
}

async function lastPrice(p) { const cs = await loadCandles({ market: p.market, id: p.symbol }, p.tf); return cs && cs.length ? cs[cs.length - 1].c : NaN; }

async function start() {
  readInputs();
  const v = validateCfg(cfg);
  if (!v.ok) { alert('Автоторговля не запущена:\n' + v.errors.join('\n')); return; }
  const lines = v.active.map((c) => `${TITLE[c]}: ${nf(cfg[c].budget)} ${CURRENCY[c]}, вход от ${nf(cfg[c].min)} до ${cfg[c].max > 0 ? nf(cfg[c].max) : 'без ограничения'}, риск ${nf(cfg[c].risk)} %, не более ${cfg[c].maxOpen} позиций`);
  const dirs = [cfg.allowLong ? 'Long' : '', cfg.allowShort ? 'Short' : ''].filter(Boolean).join(' и ');
  if (!confirm(`Разрешить виртуальную автоторговлю?\n\n${lines.join('\n')}\nНаправления: ${dirs}${cfg.strongOnly ? ', только сильные сигналы' : ''}\n\nДеньги не настоящие, ордера на биржи не отправляются. Торговля идёт, пока страница открыта.`)) return;
  try { for (const c of v.active) await applyBudget(store(c), cfg[c].budget, CURRENCY[c]); } catch (e) { alert(e.message); return; }
  run = { timer: null, busy: false, memo: new Map(), last: null, next: Date.now(), scanAt: null };
  hold(true); render(); cycle();
}

async function stop() {
  const me = run;
  if (!me) return;
  let open = 0;
  for (const c of CLS) open += (await store(c).listPositions()).filter((p) => p.status !== 'closed').length;
  const close = open > 0 && confirm(`Открытых виртуальных позиций: ${open}.\n\nОК: закрыть их все по текущей цене.\nОтмена: только остановить новые входы, позиции останутся.`);
  if (run !== me) return;
  clearTimeout(me.timer); run = null; hold(false);
  let msg = '';
  if (close) {
    for (const c of CLS) { const r = await closeAll(store(c), lastPrice); msg += `${TITLE[c]}: закрыто ${r.closed.length}${r.failed.length ? ', не удалось ' + r.failed.length : ''}. `; }
    notify('Автоторговля остановлена', msg || 'Позиции закрыты', 'deal');
  } else if (open > 0) notify('Автоторговля остановлена', 'Новые входы выключены. Открытые позиции не отслеживаются, пока автоторговля выключена: при следующем включении они догонятся по свечам.', 'reversal');
  render();
}

function readInputs() {
  const num = (id) => { const e = $(id); const v = e ? parseFloat(String(e.value).replace(',', '.')) : NaN; return Number.isFinite(v) ? v : 0; };
  for (const c of CLS) { if (!$('atOn_' + c)) return; cfg[c] = { on: $('atOn_' + c).checked, budget: num('atBud_' + c), min: num('atMin_' + c), max: num('atMax_' + c), risk: num('atRisk_' + c), maxOpen: Math.round(num('atMo_' + c)) }; }
  if (!$('atLong')) return;
  cfg.allowLong = $('atLong').checked; cfg.allowShort = $('atShort').checked; cfg.strongOnly = $('atStrong').checked; cfg.minStrength = num('atStr');
  saveCfg(localStorage, cfg);
}

const field = (id, label, val, step = 'any') => `<label style="display:flex;flex-direction:column;font-size:12px;gap:2px">${label}<input id="${id}" type="number" inputmode="decimal" step="${step}" min="0" value="${val || val === 0 ? esc(val) : ''}" style="width:112px;padding:6px;border-radius:8px"${run ? ' disabled' : ''}></label>`;
function classBlock(c) {
  const a = cfg[c];
  return `<fieldset style="border:1px solid var(--line,#ccc);border-radius:12px;margin:8px 0;padding:10px"><legend><label><input type="checkbox" id="atOn_${c}"${a.on ? ' checked' : ''}${run ? ' disabled' : ''}> <b>${TITLE[c]}</b> (${CURRENCY[c]})</label></legend>
  <div style="display:flex;flex-wrap:wrap;gap:8px">${field('atBud_' + c, 'Выделено', a.budget)}${field('atMin_' + c, 'Вход от', a.min)}${field('atMax_' + c, 'Вход до (0: без ограничения)', a.max)}${field('atRisk_' + c, 'Риск на сделку, %', a.risk)}${field('atMo_' + c, 'Макс. позиций', a.maxOpen, 1)}</div>
  <div id="atAcc_${c}" class="hint" style="margin-top:6px"></div></fieldset>`;
}

function ensureOv() {
  let o = $('atOv');
  if (!o) {
    o = document.createElement('div'); o.id = 'atOv';
    o.style.cssText = 'position:fixed;inset:0;z-index:99991;background:rgba(0,0,0,.55);display:flex;align-items:flex-start;justify-content:center;padding:10px;overflow:auto';
    document.body.appendChild(o);
  }
  return o;
}
function render() {
  const o = $('atOv'); if (!o) return;
  const dis = run ? ' disabled' : '';
  o.innerHTML = `<div style="background:var(--bg,#fff);color:var(--txt,#111);border-radius:18px;padding:16px;max-width:760px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.4)">
  <div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Автоторговля (виртуальная)</h2><button class="mini" id="atX">Закрыть</button></div>
  <p class="hint">Деньги не настоящие: приложение ведёт виртуальный счёт и не отправляет ордера на биржи. Работает только пока страница открыта и экран включён. После перезагрузки страницы разрешение нужно дать заново. Кандидаты берутся из последнего просмотра «Общего анализа» и пересчитываются по свежим свечам раз в 15 минут.</p>
  <div id="atSt" style="margin:6px 0"></div>${classBlock('crypto')}${classBlock('moex')}
  <div style="display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;margin:8px 0">
  <label><input type="checkbox" id="atLong"${cfg.allowLong ? ' checked' : ''}${dis}> Long</label><label><input type="checkbox" id="atShort"${cfg.allowShort ? ' checked' : ''}${dis}> Short</label>
  <label><input type="checkbox" id="atStrong"${cfg.strongOnly ? ' checked' : ''}${dis}> Только сильные сигналы</label>${field('atStr', 'Мин. сила сигнала, 0–100', cfg.minStrength, 1)}</div>
  <p class="hint">Short в симуляторе считается без платы за займ и funding, поэтому результат по Short оптимистичнее реального. Сумма меняется только при следующем разрешении.</p>
  <div style="display:flex;gap:8px;margin:8px 0">${run ? '<button class="btn" id="atStop">Выключить</button>' : '<button class="btn" id="atGo">Разрешить автоторговлю</button>'}</div>
  <div id="atPos"></div><div id="atLog"></div></div>`;
  $('atX').onclick = () => { o.remove(); };
  if ($('atGo')) $('atGo').onclick = start;
  if ($('atStop')) $('atStop').onclick = stop;
  o.onchange = readInputs;
  paint();
}

async function paint() {
  const b = $('atBtn'); if (b) b.textContent = 'Автоторговля' + (run ? ' ●' : '');
  if (!$('atOv')) return;
  const st = $('atSt');
  if (st) {
    const l = run && run.last;
    st.innerHTML = run ? `<b>Работает.</b> ${run.busy ? 'Идёт проход…' : 'Следующий проход в ' + hm(run.next) + '.'} ${run.scanAt ? 'Список кандидатов от ' + hm(run.scanAt) + '.' : '<b>Нет результатов просмотра: откройте «Общий анализ» и запустите просмотр.</b>'}${l ? `<br>Последний проход в ${hm(l.at)}: кандидатов ${l.candidates}, проверено ${l.checked}, открыто ${l.opened}, закрыто ${l.closed}${l.errors.length ? '. Ошибки: ' + esc(l.errors.slice(0, 3).join('; ')) : ''}.` : ''}` : '<b>Выключена.</b> Новые позиции не открываются, открытые не отслеживаются.';
  }
  let posHtml = '', logHtml = '';
  for (const c of CLS) {
    try {
      const s = store(c), acc = await s.getAccount(), el = $('atAcc_' + c);
      if (el) el.textContent = acc ? `Счёт: свободно ${nf(acc.cash)} из ${nf(acc.budget)} ${CURRENCY[c]}, результат закрытых ${nf(acc.realized)}, комиссии ${nf(acc.fees)}` : 'Счёт создаётся при разрешении автоторговли';
      const open = (await s.listPositions()).filter((p) => p.status !== 'closed');
      if (open.length) posHtml += `<h4 style="margin:10px 0 4px">${TITLE[c]}: открытые позиции</h4><div class="scroll"><table><tr><th>Актив</th><th>Напр.</th><th>Вход</th><th>Сумма</th><th>Стоп</th><th>Тейк</th><th>Статус</th></tr>${open.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.dir === 'long' ? 'Long' : 'Short'}</td><td>${nf(p.entry, 6)}</td><td>${nf(p.qty * p.entry)}</td><td>${nf(p.stop, 6)}</td><td>${nf(p.tp, 6)}</td><td>${p.status === 'review' ? 'нужна проверка' : 'открыта'}</td></tr>`).join('')}</table></div>`;
      const ds = await s.listDecisions(12);
      if (ds.length) logHtml += `<h4 style="margin:10px 0 4px">${TITLE[c]}: журнал решений</h4><div class="hint">${ds.map((d) => `${hm(d.at)} ${esc(d.kind)} ${esc(d.id && d.key ? String(d.key).split(':')[1] || d.key : '')} ${d.text ? esc(d.text) : d.net != null ? 'итог ' + nf(d.net) : ''}`).join('<br>')}</div>`;
    } catch { /* хранилище недоступно */ }
  }
  if ($('atPos')) $('atPos').innerHTML = posHtml;
  if ($('atLog')) $('atLog').innerHTML = logHtml;
}

function openWin() { ensureOv(); render(); }

if (typeof document !== 'undefined') {
  const mount = () => {
    if ($('atBtn')) return;
    const tabs = $('tabs'); if (!tabs) return;
    const b = document.createElement('button');
    b.id = 'atBtn'; b.type = 'button'; b.textContent = 'Автоторговля';
    b.onclick = (e) => { e.stopPropagation(); openWin(); };
    const after = $('ogBtn');
    if (after && after.nextSibling) tabs.insertBefore(b, after.nextSibling); else tabs.appendChild(b);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('visibilitychange', () => { if (run && !document.hidden && !run.busy && Date.now() >= run.next) cycle(); });
}
