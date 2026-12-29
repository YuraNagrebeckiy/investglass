// Лучшие идеи в Telegram: графики, оценка качества, история актива, новости, торговый план и расчёт на суммы. Использует результаты «Общего анализа» (кэш overview.js), отдельного расчёта нет.
// Графики те же, что рисует приложение (engine/ideachart.js и engine/svgchart.js): график идеи со входом, стопом, тейком, уровнями, структурой, EMA ядра и сценарием, затем свечи с RSI и MACD. Они переводятся в PNG (chartimg.js).
// Работает, пока страница открыта (видимая или фоновая вкладка). Токен и чат берутся из блока «Telegram» (tgnotify.js). Настройки идей хранятся в аккаунте (ключ ig_tgi), список отправленных только на устройстве (tgi_sent).
// Повторы: идея не отправляется, если по ней уже открыта позиция автоторговли, а уже отправленная идея повторно уходит только после паузы и только если вход сдвинулся не меньше чем на 0,5 ATR (engine/ideas.js).
import { cachedFor } from './overview.js';
import { HZS } from './engine/watch.js';
import { backtest } from './engine/backtest.js';
import { PRESETS } from './engine/signal.js';
import { IDEA_DEFAULTS, HZ_NAME, histSummary, pick, shouldSend, staleKeys, card, keyOf } from './engine/ideas.js';
import { validToken, validChat } from './engine/tgmsg.js';
import { horizonSpec } from './engine/horizons.js';
import { ideaChart } from './engine/ideachart.js';
import { candleChart } from './engine/svgchart.js';
import { levelsFrom } from './engine/sr.js';
import { svgToPng } from './chartimg.js';
import { createStore, idbBackend } from './store/simstore.js';

const $ = (id) => document.getElementById(id);
const rd = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* нет места */ } };
const cfg = () => ({ ...IDEA_DEFAULTS, ...(rd('ig_tgi') || {}), hz: { ...IDEA_DEFAULTS.hz, ...((rd('ig_tgi') || {}).hz || {}) } });
const tg = () => ({ ...(rd('tg_cfg') || {}), ...(rd('ig_tg') || {}) });
const ready = () => { const t = tg(); return validToken(t.token) && validChat(t.chat); };
const say = (ok, text) => wr('tgi_last', { at: Date.now(), ok, text });
const done = {};
let busy = false;

// Есть ли по идее открытая позиция автоторговли (счёт того же класса, ключ рынок:тикер:направление). Если хранилище недоступно, идея не блокируется.
const stores = {};
const store = (cls) => (stores[cls] ||= createStore(idbBackend('investglass-sim-' + cls)));
async function isOpen(r) {
  try {
    const list = await store(r.market === 'crypto' ? 'crypto' : 'moex').listPositions(), key = `${r.market}:${r.id}:${r.dir}`;
    return list.some((p) => p.status !== 'closed' && p.assetKey === key);
  } catch { return false; }
}

async function call(method, body) {
  const t = tg(), ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${t.token.trim()}/${method}`, { method: 'POST', body, signal: ctl.signal });
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) throw new Error((j && j.description) || 'Telegram ответил ошибкой ' + r.status);
    return j.result;
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'Telegram не ответил за 25 с' : e.message === 'Failed to fetch' ? 'api.telegram.org не открывается из этой сети' : e.message); } finally { clearTimeout(to); }
}
const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) if (v != null) f.append(k, v); return f; };

// Периоды EMA, по которым решает ядро для этого горизонта (engine/horizons.js); если не определились, линии не рисуются.
function emaPeriods(r) {
  try { const p = horizonSpec(r.market, r.horizon).ema; return Array.isArray(p) ? p : []; } catch { return []; }
}
const clean = (arr) => (arr || []).map((c) => ({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c })).filter((c) => [c.o, c.h, c.l, c.c].every(Number.isFinite));
const fmtX = (tf) => (c) => {
  const d = new Date(c.t > 1e12 ? c.t : c.t * 1000);
  return /^(1d|1w|1M)/.test(String(tf)) ? d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' }) : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

// Графики по реальным свечам основного таймфрейма идеи: график идеи со всеми слоями и свечи с RSI и MACD. Возвращает графики и причину, если их нет.
function chartsFor(r) {
  try {
    const cs = clean(r.main), tf = r.mainTf;
    if (cs.length < 10) return { svgs: [], why: `нет свечей ${tf} для графика (получено ${cs.length})` };
    const xl = fmtX(tf), emas = emaPeriods(r), title = `${r.name}, ${tf}`;
    const layers = { entry: true, stop: true, tp: true, sr: true, ema: true, swings: true, bos: true, ob: true, fvg: true };
    const one = ideaChart({ candles: cs, dir: r.dir, entry: r.price, stop: r.stop, tp: r.tp, sr: levelsFrom(cs), show: 90, offset: 0, ema: emas, xlabel: xl, title: 'График идеи ' + title, layers });
    const levels = [{ v: r.price, label: 'Вход', color: '#8b949e' }, { v: r.stop, label: 'Стоп', color: '#f85149' }, { v: r.tp, label: 'Цель', color: '#2ea043' }];
    const two = candleChart({ candles: cs, show: 90, ema: emas, levels, rsi: true, macd: true, xlabel: xl, title: 'График ' + title });
    const svgs = [one, two].filter(Boolean);
    return svgs.length ? { svgs, why: '' } : { svgs, why: 'график не нарисовался' };
  } catch (e) { return { svgs: [], why: 'ошибка рисования: ' + e.message }; }
}
function histOf(r) {
  try {
    const bt = backtest(r.main, r.dir, r.market === 'crypto' ? PRESETS.crypto : PRESETS.stocks, { stopK: r.cfg.stopK, tpK: r.cfg.tpK, fee: r.fee, maxBars: 30 });
    return histSummary(bt);
  } catch { return histSummary(null); }
}
async function newsOf(r) {
  try {
    const m = await import('./newsai.js'), s = m.newsFor(r);
    if (!s || s.score == null) return { v: 'none', lines: [] };
    const ns = await import('./engine/newsscore.js');
    return { v: ns.verdict(r.dir, s.score), lines: (s.items || []).slice(0, 3).map((x) => `${x.s > 0 ? '+' : x.s < 0 ? '−' : ''}${Math.abs(x.s)} ${x.t}${x.u ? ' ' + x.u : ''}`) };
  } catch { return { v: 'none', lines: [] }; }
}

async function send(idea, place, newsLines, now) {
  const c = card(idea, { place, news: newsLines, now }), t = tg(), chat = t.chat.trim();
  let msgId = null, why = '';
  const ch = chartsFor(idea.r);
  why = ch.why;
  if (ch.svgs.length) {
    try {
      const pngs = await Promise.all(ch.svgs.map((s) => svgToPng(s)));
      const m = await call('sendPhoto', form({ chat_id: chat, photo: pngs[0], caption: c.caption }));
      msgId = m.message_id;
      for (const bl of pngs.slice(1)) { try { await call('sendPhoto', form({ chat_id: chat, photo: bl, reply_to_message_id: msgId })); } catch (e) { say(false, 'второй график не отправлен: ' + e.message); } }
    } catch (e) { why = e.message; say(false, 'график не отправлен: ' + e.message); }
  }
  const text = msgId ? c.text : (c.text + `\n\n⚠ График не отправлен: ${why || 'причина неизвестна'}`).slice(0, 4000);
  const m2 = await call('sendMessage', form({ chat_id: chat, text, reply_to_message_id: msgId, disable_web_page_preview: 'true' }));
  return msgId || m2.message_id;
}

async function process(hz, c, force) {
  const o = cfg(), sent = rd('tgi_sent') || {}, now = Date.now();
  const top = [...c.results].sort((a, b) => b.score - a.score).slice(0, 12), items = [], extra = {};
  for (const r of top) { const n = await newsOf(r); extra[keyOf(r, hz)] = n; items.push({ r, hz, hist: histOf(r), news: n.v }); }
  const ideas = pick(items, o);
  let n = 0;
  for (const idea of ideas) {
    if (!force && !shouldSend(sent[idea.key], idea, now, o.cooldownH)) continue;
    if (!force && await isOpen(idea.r)) continue;
    const id = await send(idea, ideas.indexOf(idea) + 1, extra[idea.key].lines, now);
    sent[idea.key] = { at: now, tier: idea.tier, hz, msgId: id, stale: false, entry: idea.r.price, atr: idea.r.atr }; n++;
    if (force) break;
  }
  const alive = new Set(c.results.map((r) => keyOf(r, hz)));
  for (const k of staleKeys(sent, alive, hz, now)) {
    try { await call('sendMessage', form({ chat_id: tg().chat.trim(), text: `⚪ Идея устарела: ${k.split(':')[1]} ${k.split(':')[2] === 'long' ? 'Long' : 'Short'} (${HZ_NAME[hz]}). Условия отбора больше не выполняются, прежний вход не актуален.`, reply_to_message_id: sent[k].msgId })); } catch { /* ответ не удался */ }
    sent[k].stale = true;
  }
  for (const k of Object.keys(sent)) if (now - sent[k].at > 7 * 86400e3) delete sent[k];
  wr('tgi_sent', sent);
  return { n, found: ideas.length };
}

async function run(force) {
  if (busy || !ready()) return;
  busy = true; draw();
  try {
    const o = cfg(); let n = 0, found = 0, any = false;
    for (const hz of HZS) {
      if (!force && !o.hz[hz]) continue;
      const c = cachedFor(hz);
      if (!c || (!force && done[hz] === c.at)) continue;
      any = true; done[hz] = c.at;
      const r = await process(hz, c, force); n += r.n; found += r.found;
      if (force && n) break;
    }
    if (force || n) say(true, any ? (n ? `отправлено идей: ${n}` : found ? 'новых идей нет (пауза повтора или идея уже отправлена)' : 'качественных сигналов нет') : 'нет результатов «Общего анализа»: запустите просмотр');
  } catch (e) { say(false, e.message); } finally { busy = false; draw(); }
}

function draw() {
  const box = $('tgiBox');
  if (!box) return;
  const o = cfg(), last = rd('tgi_last');
  box.innerHTML = `<details><summary><b>Лучшие идеи в Telegram</b> <span class="hint">${o.on ? 'включены' : 'выключены'}</span></summary>
  <p class="hint">Раз в проход просмотра в чат уходят до ${o.max} лучших идей: два графика приложения (график идеи со входом, стопом, тейком, уровнями, структурой и EMA, затем свечи с RSI и MACD), оценка качества 0–100 (это не вероятность), история этого актива на таких сигналах, новости, план и расчёт на суммы. «Топ» проходит жёсткие критерии и считается с коэффициентом ×1,5. Если сигнал пропал, карточка помечается устаревшей. Одна и та же идея повторно не уходит: после паузы она отправляется снова, только если вход сдвинулся не меньше чем на 0,5 ATR; идея по уже открытой позиции автоторговли не отправляется. Работает, пока страница открыта (даже в фоновой вкладке); токен и чат берутся из блока «Telegram».</p>
  ${ready() ? '' : '<p class="hint" style="color:var(--bad)">Сначала заполните токен и чат в блоке «Telegram».</p>'}
  <div class="row"><label><input type="checkbox" id="tgiOn"${o.on ? ' checked' : ''}> Присылать идеи</label><label><input type="checkbox" id="tgiTop"${o.topOnly ? ' checked' : ''}> Только топ</label>${HZS.map((k) => `<label><input type="checkbox" data-h="${k}"${o.hz[k] ? ' checked' : ''}> ${HZ_NAME[k]}</label>`).join('')}</div>
  <div class="row"><label>Мин. оценка <input type="number" id="tgiMin" min="0" max="100" value="${o.minScore}" style="width:70px"></label><label>Идей за проход <input type="number" id="tgiMax" min="1" max="10" value="${o.max}" style="width:60px"></label><label>Пауза повтора, ч <input type="number" id="tgiCd" min="1" max="72" value="${o.cooldownH}" style="width:60px"></label></div>
  <div class="row"><button class="btn sm" id="tgiSave">Сохранить</button><button class="btn sm ghost" id="tgiNow"${busy ? ' disabled' : ''}>Отправить лучшую идею сейчас</button></div>
  ${busy ? '<p class="hint">Готовлю и отправляю…</p>' : last ? `<p class="hint" style="color:var(${last.ok ? '--ok' : '--bad'})">${new Date(last.at).toLocaleTimeString('ru-RU', { timeStyle: 'short' })}: ${String(last.text).replace(/[<>&]/g, '')}</p>` : ''}</details>`;
  const read = () => ({ on: $('tgiOn').checked, topOnly: $('tgiTop').checked, minScore: Math.min(100, Math.max(0, +$('tgiMin').value || 0)), max: Math.min(10, Math.max(1, Math.round(+$('tgiMax').value) || 3)), cooldownH: Math.min(72, Math.max(1, +$('tgiCd').value || 6)), hz: Object.fromEntries(HZS.map((k) => [k, !!box.querySelector(`[data-h="${k}"]`).checked])) });
  $('tgiSave').onclick = () => { wr('ig_tgi', read()); say(true, 'настройки сохранены'); draw(); };
  $('tgiNow').onclick = () => { wr('ig_tgi', read()); run(true); };
}
function mount() {
  if ($('tgiBox')) return;
  const a = $('tgBox') || $('apBox');
  if (!a) return;
  const b = document.createElement('div');
  b.id = 'tgiBox'; b.style.margin = '8px 0';
  a.insertAdjacentElement('afterend', b);
  draw();
}
if (typeof document !== 'undefined') {
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  mount();
  setInterval(() => { if (cfg().on) run(false); }, 60000);
}
