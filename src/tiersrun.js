// Три уровня отбора в Telegram (этап 3): цикл просмотра, автомат уровней и сообщения. Работает, пока страница открыта; по умолчанию выключен.
// Кандидаты те же, что у автоторговли (результаты «Общего анализа»), расчёт идёт через assess() (analyzer.js + entryGate с настройками автоторговли), поэтому уровни и решения совпадают с торговым ядром.
// Токен и чат берутся из блока «Telegram». Состояние уровней и история хранятся на устройстве (tiers_state). Неотправленные сообщения ставятся в очередь и повторяются.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { createStore, idbBackend } from './store/simstore.js';
import { cachedFor } from './overview.js';
import { HZS } from './engine/watch.js';
import { horizonSpec } from './engine/horizons.js';
import { assess } from './engine/assess.js';
import { loadCfg, toEngineCfg } from './engine/autocfg.js';
import { observe, load, save, keyOf, summary, recent, emptyState } from './engine/tierstate.js';
import { format, notBought, examples, sizeFor } from './engine/tgtiers.js';
import { validToken, validChat } from './engine/tgmsg.js';
import { HZ_NAME } from './engine/ideas.js';
import { fmtT } from './engine/tgtiers.js';

const $ = (id) => document.getElementById(id);
const rd = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const DEF = { on: false, tiers: { WATCH: false, POTENTIAL: true, TOP: true }, hz: { short: false, mid: true, long: true }, maxMsgs: 8, everyMin: 15 };
const cfg = () => { const c = rd('ig_tgt') || {}; return { ...DEF, ...c, tiers: { ...DEF.tiers, ...(c.tiers || {}) }, hz: { ...DEF.hz, ...(c.hz || {}) } }; };
const tg = () => ({ ...(rd('tg_cfg') || {}), ...(rd('ig_tg') || {}) });
const ready = () => { const t = tg(); return validToken(t.token) && validChat(t.chat); };
const say = (ok, text) => wr('tgt_last', { at: Date.now(), ok, text });
const clsOf = (m) => (m === 'crypto' ? 'crypto' : 'moex');
const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stores = {};
const store = (cls) => (stores[cls] ||= createStore(idbBackend('investglass-sim-' + cls)));
let busy = false, nextAt = 0, fees = null;

async function getFees() {
  if (fees) return fees;
  const j = await fetch('config/fees.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null), b0 = j && j.brokers && j.brokers[0];
  fees = { crypto: (j && j.crypto && j.crypto.okx && j.crypto.okx.spot && j.crypto.okx.spot.taker) || 0.001, moex: b0 ? b0.brokerRate + b0.exchangeStock : 0.001 };
  return fees;
}
// Загрузка свечей как в автоторговле (autopanel.js): те же источники и недоступные таймфреймы.
function loadCandles(c, tf) {
  if (c.market === 'crypto') return NO_OKX.has(tf) ? Promise.reject(new Error('tf')) : okx.candles(c.id, tf, 300);
  if (NO_MOEX.has(tf)) return Promise.reject(new Error('tf'));
  if (c.market === 'fx') return moex.fx(c.id.replace('RUB', ''), tf).then((r) => r.candles);
  return moex.candles(c.id, tf);
}
// Время котировки: свежие свечи загружены сейчас; если данные пришли из сохранённой копии, время копии (тогда котировка считается неактуальной).
function quoteAt(market) {
  const snap = market === 'crypto' ? okx.state : moex.usedSnapshot;
  if (snap && snap.sheet) { const t = +new Date(snap.updated); return Number.isFinite(t) ? t : 1; }
  return Date.now();
}
function exchangeOf(market) {
  if (market !== 'crypto') return 'Мосбиржа';
  return okx.state.binance ? 'Binance (OKX недоступен)' : okx.state.alt ? okx.state.alt + ' (OKX недоступен)' : 'OKX';
}
function collect() {
  const seen = new Set(), list = [];
  for (const hz of HZS) {
    const c = cachedFor(hz);
    if (!c) continue;
    for (const r of c.results) { const k = keyOf(r.market, r.id, hz); if (!seen.has(k)) { seen.add(k); list.push({ market: r.market, id: r.id, name: r.name, hz }); } }
  }
  return list;
}
async function newsOf(c, dir) {
  try {
    const m = await import('./newsai.js'), s = m.newsFor(c);
    if (!s || s.score == null) return null;
    const ns = await import('./engine/newsscore.js');
    return { verdict: ns.verdict(dir, s.score), items: s.items || [] };
  } catch { return null; }
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

async function call(method, params) {
  const t = tg(), ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${t.token.trim()}/${method}`, { method: 'POST', body: new URLSearchParams(params), signal: ctl.signal });
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) throw new Error((j && j.description) || 'Telegram ответил ошибкой ' + r.status);
    return j.result;
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'Telegram не ответил за 25 с' : e.message === 'Failed to fetch' ? 'api.telegram.org не открывается из этой сети' : e.message); } finally { clearTimeout(to); }
}
const sendText = (text) => call('sendMessage', { chat_id: tg().chat.trim(), text, disable_web_page_preview: 'true' });

// Очередь повторной отправки: сообщение не теряется, если Telegram временно недоступен.
async function flushQueue() {
  const q = (rd('tgt_queue') || []).filter((x) => Date.now() - x.at < 6 * 3600e3), left = [];
  for (const m of q) { try { await sendText(m.text); await sleep(1100); } catch { left.push(m); } }
  wr('tgt_queue', left.slice(-20));
  return left.length;
}
async function deliver(texts) {
  let sent = 0;
  const q = rd('tgt_queue') || [];
  for (let i = 0; i < texts.length; i++) {
    try { await sendText(texts[i]); sent++; await sleep(1100); } catch (e) { for (const t of texts.slice(i)) q.push({ text: t, at: Date.now() }); wr('tgt_queue', q.slice(-20)); return { sent, error: e.message }; }
  }
  return { sent, error: null };
}

// Почему TOP не куплен: берём решения автоторговли по тому же ключу и сообщаем причину один раз на каждую причину.
async function notBoughtMsgs(items, resBy, acfg, now) {
  const out = [], nb = rd('tgt_nb') || {}, running = localStorage.getItem('ig_autotrade_run') === '1';
  for (const [key, it] of Object.entries(items)) {
    if (it.tier !== 'TOP') { delete nb[key]; continue; }
    if (now - it.since < 16 * 60e3) continue;
    const [market, id] = key.split(':'), cls = clsOf(market);
    let code = null, text = '';
    try {
      const open = (await store(cls).listPositions()).filter((p) => p.status !== 'closed' && (p.symbol === id || p.id === id));
      if (open.length) { delete nb[key]; continue; }
      if (!running) code = 'stopped';
      else if (!acfg[cls] || !acfg[cls].on) code = 'class_off';
      else {
        const d = (await store(cls).listDecisions(200)).filter((x) => x.key === key && String(x.kind).startsWith('skip:') && now - x.at < 40 * 60e3).sort((a, b) => a.at - b.at).pop();
        if (d) { code = String(d.kind).slice(5); text = d.text || ''; }
      }
    } catch { /* хранилище недоступно: причину не сообщаем */ }
    if (!code || nb[key] === code) continue;
    nb[key] = code;
    const meta = resBy[key];
    out.push(notBought((meta && meta.name) || id, it.dir, code, text, now));
  }
  wr('tgt_nb', nb);
  return out;
}

async function cycle(manual) {
  if (busy) return;
  const o = cfg();
  if (!manual && !o.on) return;
  if (!ready()) { say(false, 'Сначала заполните токен и чат в блоке «Telegram».'); draw(); return; }
  busy = true; draw();
  try {
    const now = Date.now(), f = await getFees(), acfg = loadCfg(localStorage);
    const all = collect().filter((c) => o.hz[c.hz]), cands = all.slice(0, 40), failed = new Set(all.slice(40).map((c) => keyOf(c.market, c.id, c.hz)));
    if (!all.length) { say(false, 'Нет результатов «Общего анализа»: запустите просмотр по выбранным горизонтам.'); return; }
    await flushQueue();
    const results = [], resBy = {};
    await pool(cands, 3, async (c) => {
      const key = keyOf(c.market, c.id, c.hz), spec = horizonSpec(c.market, c.hz), byTf = {};
      try {
        await Promise.all(spec.tfs.map(async (tf) => { try { byTf[tf] = await loadCandles(c, tf); } catch { /* таймфрейма нет: ядро отметит ограничение */ } }));
        if (!Object.keys(byTf).length) { failed.add(key); return; }
        const r = spec.roles, cs = (byTf[r.entry] && byTf[r.entry].length ? byTf[r.entry] : byTf[r.primary]) || [], price = cs.length ? cs[cs.length - 1].c : NaN;
        const cls = clsOf(c.market), fee = f[cls], input = { market: c.market, id: c.id, byTf, hz: c.hz, now, fee };
        const base = { price, quoteAt: quoteAt(c.market), gateCfg: toEngineCfg(acfg, cls, fee) };
        let res = assess(input, base);
        if (res.dir) { const news = await newsOf(c, res.dir); if (news) res = assess(input, { ...base, news }); }
        results.push({ key, res });
        const a = acfg[cls] || {};
        resBy[key] = { name: c.name, exchange: exchangeOf(c.market), roles: spec.roles, now, size: res.plan ? sizeFor({ budget: a.budget, riskPct: a.risk, entry: res.plan.entry, stop: res.plan.stop, min: a.min, max: a.max, fee }) : null, res };
      } catch { failed.add(key); }
    });
    const prev = load(localStorage), prevDir = {};
    for (const [k, v] of Object.entries(prev.items)) prevDir[k] = v.dir;
    const r = observe(prev, results, now, { failed, scope: (k) => !!o.hz[k.split(':')[2]] });
    save(localStorage, r.state);
    const order = { TOP: 0, POTENTIAL: 1, WATCH: 2 };
    const want = r.notify.filter((n) => o.tiers[n.kind === 'cancel' || n.kind === 'dropped' ? n.from : n.tier]).sort((a, b) => (order[a.tier] ?? 3) - (order[b.tier] ?? 3));
    const msgs = want.slice(0, o.maxMsgs).map((n) => { const m = resBy[n.key] || {}; return format(n, m.res || null, { ...m, prevDir: prevDir[n.key], now }); });
    const cut = want.length - msgs.length;
    if (cut > 0) msgs.push(`Ещё ${cut} сообщ. об изменении уровней не отправлено из-за лимита ${o.maxMsgs} за проход. Все переходы записаны в историю на странице.`);
    msgs.push(...(await notBoughtMsgs(r.state.items, resBy, acfg, now)));
    const d = msgs.length ? await deliver(msgs) : { sent: 0, error: null };
    const s = summary(r.state).counts;
    say(!d.error, `${new Date().toLocaleTimeString('ru-RU', { timeStyle: 'short' })}: проверено ${results.length} из ${cands.length}, WATCH ${s.WATCH}, POTENTIAL ${s.POTENTIAL}, TOP ${s.TOP}; отправлено ${d.sent}${d.error ? ', ошибка Telegram: ' + d.error + ' (сообщения в очереди)' : ''}${failed.size ? `, без данных ${failed.size}` : ''}${r.held.length ? `, без свежей котировки ${r.held.length}` : ''}`);
  } catch (e) { say(false, 'Ошибка: ' + e.message); } finally { busy = false; nextAt = Date.now() + cfg().everyMin * 60e3; draw(); }
}

async function sendExamples() {
  if (!ready()) { say(false, 'Сначала заполните токен и чат в блоке «Telegram».'); draw(); return; }
  busy = true; draw();
  const d = await deliver(examples(Date.now()).map((e) => e.text));
  say(!d.error, d.error ? 'Примеры не отправлены: ' + d.error : 'Отправлено 3 тестовых примера: WATCH, POTENTIAL, TOP SIGNAL.');
  busy = false; draw();
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KIND = { enter: 'вход в список', up: 'повышен', down: 'понижен', update: 'обновление', cancel: 'сигнал отменён', dropped: 'исключён', expired: 'нет данных сутки' };
function draw() {
  const box = $('tgtBox');
  if (!box) return;
  const o = cfg(), last = rd('tgt_last'), st = load(localStorage), s = summary(st).counts, hist = recent(st, 8), q = (rd('tgt_queue') || []).length;
  box.innerHTML = `<details><summary><b>Три уровня отбора в Telegram</b> <span class="hint">${o.on ? 'включены' : 'выключены'}: WATCH ${s.WATCH}, POTENTIAL ${s.POTENTIAL}, TOP ${s.TOP}</span></summary>
  <p class="hint">Раз в ${o.everyMin} минут активы из результатов «Общего анализа» проходят то же ядро, что и автоторговля, и распределяются по уровням WATCH, POTENTIAL, TOP SIGNAL. Сообщение уходит при входе в уровень, повышении, понижении, отмене или заметном изменении, а не каждый проход. Работает, пока страница открыта; сделки не открывает. Токен и чат берутся из блока «Telegram».</p>
  <div class="row"><label><input type="checkbox" id="tgtOn"${o.on ? ' checked' : ''}> Присылать</label>${['WATCH', 'POTENTIAL', 'TOP'].map((k) => `<label><input type="checkbox" data-t="${k}"${o.tiers[k] ? ' checked' : ''}> ${k}</label>`).join('')}${HZS.map((k) => `<label><input type="checkbox" data-h="${k}"${o.hz[k] ? ' checked' : ''}> ${HZ_NAME[k]}</label>`).join('')}</div>
  <div class="row"><label>Сообщений за проход, не больше <input type="number" id="tgtMax" min="1" max="30" value="${o.maxMsgs}" style="width:64px"></label><label>Период, мин <input type="number" id="tgtEvery" min="5" max="120" value="${o.everyMin}" style="width:64px"></label></div>
  <div class="row"><button class="btn sm" id="tgtSave">Сохранить</button><button class="btn sm ghost" id="tgtNow"${busy ? ' disabled' : ''}>Проверить сейчас</button><button class="btn sm ghost" id="tgtEx"${busy ? ' disabled' : ''}>Отправить тестовые примеры</button><button class="btn sm ghost" id="tgtRst">Сбросить историю уровней</button></div>
  ${busy ? '<p class="hint">Идёт проверка…</p>' : last ? `<p class="hint" style="color:var(${last.ok ? '--ok' : '--bad'})">${esc(last.text)}</p>` : ''}${q ? `<p class="hint">В очереди на повторную отправку: ${q}.</p>` : ''}
  ${hist.length ? `<p class="hint"><b>Последние переходы:</b><br>${hist.map((h) => `${esc(fmtT(h.at))} ${esc(h.key.split(':')[1])} (${esc(HZ_NAME[h.key.split(':')[2]] || '')}): ${esc(KIND[h.kind] || h.kind)}${h.to ? ' → ' + esc(h.to) : ''}${h.reason ? ' · ' + esc(h.reason) : ''}`).join('<br>')}</p>` : ''}</details>`;
  const read = () => ({ on: $('tgtOn').checked, tiers: Object.fromEntries(['WATCH', 'POTENTIAL', 'TOP'].map((k) => [k, !!box.querySelector(`[data-t="${k}"]`).checked])), hz: Object.fromEntries(HZS.map((k) => [k, !!box.querySelector(`[data-h="${k}"]`).checked])), maxMsgs: Math.min(30, Math.max(1, Math.round(+$('tgtMax').value) || 8)), everyMin: Math.min(120, Math.max(5, Math.round(+$('tgtEvery').value) || 15)) });
  $('tgtSave').onclick = () => { wr('ig_tgt', read()); say(true, 'настройки сохранены'); nextAt = 0; draw(); };
  $('tgtNow').onclick = () => { wr('ig_tgt', read()); cycle(true); };
  $('tgtEx').onclick = sendExamples;
  $('tgtRst').onclick = () => { if (confirm('Стереть сохранённые уровни и историю переходов? Активы заново войдут в список и могут прислать сообщения.')) { save(localStorage, emptyState()); wr('tgt_nb', {}); draw(); } };
}
function mount() {
  if ($('tgtBox')) return;
  const a = $('tgiBox') || $('tgBox');
  if (!a) return;
  const b = document.createElement('div');
  b.id = 'tgtBox'; b.style.margin = '8px 0';
  a.insertAdjacentElement('afterend', b);
  draw();
}
if (typeof document !== 'undefined') {
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  mount();
  setInterval(() => { if (cfg().on && !document.hidden && !busy && Date.now() >= nextAt) cycle(false); }, 60000);
}
