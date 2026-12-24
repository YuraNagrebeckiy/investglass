// Отчёт «почему автоторговля не вошла в сделку» (логика и тесты: engine/autodiag.js).
// После каждого прохода автоторговли заново проверяет каждого кандидата теми же правилами и теми же настройками (ядро анализа, проверка входа, лимиты суммы) и записывает вердикт, силу, цвета индикаторов и точную причину отказа,
// в том числе «тихие» (сигнала больше нет), которые в журнал решений не пишутся. Ничего не открывает и не закрывает, стратегию и autopanel.js не меняет. Работает, пока страница открыта.
// В панели автоторговли появляется блок с последним проходом и кнопки скачивания отчёта (CSV и JSON): в нём также настройки, журнал решений и состояние Telegram и новостей без токенов и ключей.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { createStore, idbBackend } from './store/simstore.js';
import { analyzeHorizon } from './engine/analyzer.js';
import { horizonSpec } from './engine/horizons.js';
import { entryGate, buildDecision } from './engine/entrygate.js';
import { openWithLimits } from './engine/autotrade.js';
import { loadCfg, toEngineCfg } from './engine/autocfg.js';
import { cachedFor } from './overview.js';
import { HZS } from './engine/watch.js';
import { HZ } from './engine/scan.js';
import { getSpec } from './engine/specs.js';
import { makeRecord, pushPass, summaryOf, csvOf, reportOf, reasonRu } from './engine/autodiag.js';

const KEY = 'ig_diag', RUNKEY = 'ig_autotrade_run', ALIVE = 'ig_autotrade_alive', CLS = ['crypto', 'moex'];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rd = (k, d = null) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const clsOf = (m) => (m === 'crypto' ? 'crypto' : 'moex');
const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
const SPEC_MARKET = { stock: 'stock', fund: 'fund', crypto: 'crypto' };
const lotOf = (c) => { const s = getSpec(SPEC_MARKET[c.market] || c.market, c.id); return s && s.lot > 0 ? s.lot : 0; };
const hm = (t) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const stores = {};
const store = (cls) => (stores[cls] ||= createStore(idbBackend('investglass-sim-' + cls)));
let busy = false, fees = null, lastErr = '';

// Те же источники свечей и недоступные таймфреймы, что у автоторговли (autopanel.js).
function loadCandles(c, tf) {
  if (c.market === 'crypto') return NO_OKX.has(tf) ? Promise.reject(new Error('tf')) : okx.candles(c.id, tf, 300);
  if (NO_MOEX.has(tf)) return Promise.reject(new Error('tf'));
  if (c.market === 'fx') return moex.fx(c.id.replace('RUB', ''), tf).then((r) => r.candles);
  return moex.candles(c.id, tf);
}
async function getFees() {
  if (fees) return fees;
  const j = await fetch('config/fees.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null), b0 = j && j.brokers && j.brokers[0];
  fees = { crypto: (j && j.crypto && j.crypto.okx && j.crypto.okx.spot && j.crypto.okx.spot.taker) || 0.001, moex: b0 ? b0.brokerRate + b0.exchangeStock : 0.001 };
  return fees;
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
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

async function runDiag(manual) {
  if (busy) return;
  if (!manual && (localStorage.getItem(RUNKEY) !== '1' || document.hidden)) return;
  busy = true; lastErr = ''; draw();
  try {
    const now = Date.now(), f = await getFees(), cfg = loadCfg(localStorage), { list, at } = collect(), cands = list.slice(0, 40), recs = [], accts = {}, open = {};
    for (const cls of CLS) { try { const s = store(cls); accts[cls] = await s.getAccount(); open[cls] = (await s.listPositions()).filter((p) => p.status !== 'closed'); } catch { accts[cls] = null; open[cls] = []; } }
    await pool(cands, 3, async (c) => {
      const cls = clsOf(c.market), a = cfg[cls] || {};
      const note = (reason, text) => recs.push(makeRecord({ c, cls, note: { reason, text }, now }));
      try {
        if (!a.on) return note('class_off');
        if (!accts[cls]) return note('no_account');
        const mine = open[cls].filter((p) => p.symbol === c.id);
        if (a.maxOpen > 0 && open[cls].length >= a.maxOpen && !mine.length) return note('max_open');
        const spec = horizonSpec(c.market, c.hz), byTf = {};
        for (const tf of spec.tfs) { try { byTf[tf] = await loadCandles(c, tf); } catch { /* таймфрейма нет: ядро отметит ограничение данных */ } }
        const an = analyzeHorizon({ market: c.market, id: c.id, byTf, hz: c.hz, now, fee: f[cls] });
        const r = an.spec ? an.spec.roles : spec.roles, cs = (byTf[r.entry] && byTf[r.entry].length ? byTf[r.entry] : byTf[r.primary]) || [], price = cs.length ? cs[cs.length - 1].c : NaN;
        const ec = toEngineCfg(cfg, cls, f[cls]), gate = entryGate(an, price, { ...ec, sizing: 'slots', now });
        let size = null;
        if (gate.ok && !mine.length) {
          const { decision, candles } = buildDecision(an, { name: c.name, price, nowSec: Math.floor(now / 1000), fee: ec.feeRate });
          size = openWithLimits(accts[cls], open[cls], decision, candles, { riskPct: ec.riskPct, reservePct: ec.reservePct, allowShort: ec.allowShort !== false, minNotional: ec.minNotional, maxNotional: ec.maxNotional, sizing: 'slots', maxOpen: ec.maxOpen, maxSameDir: ec.maxSameDir, lot: lotOf(c), lev: ec.lev, fundingRate8h: ec.fundingRate8h });
        }
        recs.push(makeRecord({ c, cls, an, price, gate, size, openPos: mine.length > 0, now }));
      } catch (e) { note('error', 'ошибка проверки: ' + e.message); }
    });
    const pass = { at: now, scanAt: at, listed: list.length, checked: cands.length, manual: !!manual, recs };
    wr(KEY, pushPass(rd(KEY, []), pass));
  } catch (e) { lastErr = e.message; } finally { busy = false; draw(); }
}

// Состояние Telegram и новостей без токенов, чата и ключей.
function snapshot() {
  const tg = { ...(rd('tg_cfg') || {}), ...(rd('ig_tg') || {}) }, tgi = rd('ig_tgi') || {}, tgt = rd('ig_tgt') || {}, sent = rd('tgi_sent') || {}, na = rd('na_cfg') || {};
  const sentAt = Object.values(sent).map((x) => x && x.at).filter(Boolean).sort((a, b) => b - a);
  const stamp = (o) => (o && o.at ? { ...o, at: new Date(o.at).toISOString() } : o || null);
  return {
    telegram: {
      configured: !!(tg.token && tg.chat), autotradeMessages: { on: !!tg.on, entries: !!tg.entries, exits: !!tg.exits, service: !!tg.service }, autotradeLast: stamp(rd('tg_last')),
      ideas: { on: !!tgi.on, topOnly: !!tgi.topOnly, hz: tgi.hz || null, minScore: tgi.minScore ?? null, max: tgi.max ?? null, cooldownH: tgi.cooldownH ?? null, last: stamp(rd('tgi_last')), sentCards: sentAt.length, lastCardAt: sentAt[0] ? new Date(sentAt[0]).toISOString() : null },
      tiers: { on: !!tgt.on, tiers: tgt.tiers || null, hz: tgt.hz || null, maxMsgs: tgt.maxMsgs ?? null, everyMin: tgt.everyMin ?? null, last: stamp(rd('tgt_last')), queue: (rd('tgt_queue') || []).length },
      note: 'Все сообщения уходят с самой страницы, пока она открыта и видна; в свёрнутой или выгруженной вкладке отправки нет.',
    },
    news: { enabled: !!na.enabled, slots: na.slots || null, daily: na.daily ?? null, usage: rd('na_usage'), last: stamp(rd('na_last')), checkedModels: rd('na_ok', []), scoredAssets: Object.keys(rd('na_scores', {})).length, hasKey: !!(localStorage.getItem('ig_na_key') || localStorage.getItem('na_key')) },
  };
}

async function buildReport() {
  const decisions = [];
  for (const cls of CLS) { try { for (const d of await store(cls).listDecisions(300)) decisions.push({ cls, at: d.at ? new Date(d.at).toISOString() : null, kind: d.kind, key: d.key, text: d.text }); } catch { /* журнал недоступен */ } }
  const cfg = loadCfg(localStorage), { list, at } = collect(), s = snapshot();
  const meta = { page: location.origin + location.pathname, running: localStorage.getItem(RUNKEY) === '1', lastBeat: +localStorage.getItem(ALIVE) ? new Date(+localStorage.getItem(ALIVE)).toISOString() : null, candidates: list.length, candidatesFrom: at ? new Date(at).toISOString() : null, hidden: document.hidden, userAgent: navigator.userAgent };
  return reportOf({ now: Date.now(), meta, cfg, passes: rd(KEY, []), decisions: decisions.sort((a, b) => String(b.at).localeCompare(String(a.at))), telegram: s.telegram, news: s.news });
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');

const CSS = `#adBox{margin:10px 0}#adBox details{border:1px solid var(--field-b);border-radius:10px;background:var(--kpi);color:var(--txt)}
#adBox summary{cursor:pointer;padding:10px 12px;font-size:14px;font-weight:600;color:var(--txt)}#adBox .b{padding:2px 12px 12px;font-size:13.5px;line-height:1.5;color:var(--txt)}
#adBox table{border-collapse:collapse;width:100%;margin:6px 0}#adBox td,#adBox th{border:1px solid var(--field-b);padding:4px 7px;text-align:left;vertical-align:top;font-size:13px}
#adBox .ok{color:var(--ok,#3F7052);font-weight:600}#adBox .no{color:var(--bad,#A94841)}#adBox .row{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}`;

function draw() {
  const box = $('adBox');
  if (!box) return;
  const passes = rd(KEY, []), last = passes[passes.length - 1], sum = last ? summaryOf(last.recs) : null;
  const head = busy ? 'идёт проверка…' : last ? `последняя проверка ${hm(last.at)}: кандидатов ${last.recs.length}, вход возможен ${sum.enter}, в сделке ${sum.open}, отказов ${sum.reject}` : 'проверок пока нет';
  const order = { 'вход возможен': 0, 'отказ': 1, 'в сделке': 2 };
  const rows = last ? [...last.recs].sort((a, b) => (order[a.decision] ?? 3) - (order[b.decision] ?? 3) || String(a.name).localeCompare(String(b.name))).map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${esc((HZ[x.hz] && HZ[x.hz].label) || x.hz)}</td><td>${x.verdict ? esc(x.verdict) + (x.strength != null ? ', сила ' + x.strength : '') : '—'}</td><td class="${x.decision === 'вход возможен' ? 'ok' : x.decision === 'отказ' ? 'no' : ''}">${esc(x.decision)}</td><td>${esc(x.text || reasonRu(x.reason))}${x.lights ? `<br><small>${esc(x.tfs.primary)}: ${esc(x.lights.primary)}; ${esc(x.tfs.confirm)}: ${esc(x.lights.confirm)}</small>` : ''}</td></tr>`).join('') : '';
  box.innerHTML = `<details${box.dataset.open === '1' ? ' open' : ''}><summary>Почему не вошёл в сделку: ${esc(head)}</summary><div class="b">
  <p>Здесь результат повторной проверки каждого кандидата теми же правилами и настройками, что у автоторговли. Тихие отказы («сигнала больше нет») тоже записываются. Скачайте отчёт и пришлите его: по нему видна точная причина по каждому активу.${last && last.scanAt ? ` Список кандидатов от ${hm(last.scanAt)}.` : ''}</p>
  <div class="row"><button class="mini" id="adNow"${busy ? ' disabled' : ''}>Проверить сейчас</button><button class="mini" id="adCsv">Скачать отчёт (CSV)</button><button class="mini" id="adJson">Скачать отчёт (JSON)</button></div>
  ${lastErr ? `<p class="no">Ошибка: ${esc(lastErr)}</p>` : ''}${rows ? `<div class="scroll"><table><tr><th>Актив</th><th>Горизонт</th><th>Вердикт ядра</th><th>Решение</th><th>Причина</th></tr>${rows}</table></div>` : '<p>Первая проверка появится после ближайшего прохода автоторговли или по кнопке «Проверить сейчас».</p>'}</div></details>`;
  const d = box.querySelector('details');
  d.addEventListener('toggle', () => { box.dataset.open = d.open ? '1' : '0'; });
  $('adNow').onclick = () => runDiag(true);
  $('adCsv').onclick = () => download(`autotrade-diag-${stamp()}.csv`, csvOf(rd(KEY, [])), 'text/csv;charset=utf-8');
  $('adJson').onclick = async () => download(`autotrade-diag-${stamp()}.json`, JSON.stringify(await buildReport(), null, 1), 'application/json');
}

function mount() {
  const all = $('apAll');
  if (!all || $('adBox')) return;
  if (!document.getElementById('adStyle')) { const s = document.createElement('style'); s.id = 'adStyle'; s.textContent = CSS; document.head.appendChild(s); }
  const b = document.createElement('div');
  b.id = 'adBox';
  (all.parentElement || all).insertAdjacentElement('afterend', b);
  draw();
}

if (typeof document !== 'undefined' && typeof localStorage !== 'undefined') {
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  mount();
  // Проверка запускается следом за проходом автоторговли: по обновлению метки «жива» (ig_autotrade_alive), не чаще раза в 5 минут.
  let seen = localStorage.getItem(ALIVE), lastRun = 0;
  setInterval(() => {
    const a = localStorage.getItem(ALIVE);
    if (a === seen) return;
    seen = a;
    if (Date.now() - lastRun < 5 * 60e3) return;
    lastRun = Date.now();
    setTimeout(() => runDiag(false), 5000);
  }, 8000);
}
