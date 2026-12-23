// Лучшие идеи в Telegram: график, оценка качества, история актива, новости, торговый план и расчёт на суммы. Использует результаты «Общего анализа» (кэш overview.js), отдельного расчёта нет.
// Работает, пока страница открыта. Токен и чат берутся из блока «Telegram» (tgnotify.js). Настройки идей хранятся в аккаунте (ключ ig_tgi), список отправленных только на устройстве (tgi_sent).
import { cachedFor } from './overview.js';
import { HZS } from './engine/watch.js';
import { backtest } from './engine/backtest.js';
import { PRESETS } from './engine/signal.js';
import { IDEA_DEFAULTS, HZ_NAME, histSummary, pick, shouldSend, staleKeys, card, keyOf, px } from './engine/ideas.js';
import { validToken, validChat } from './engine/tgmsg.js';
import { horizonSpec } from './engine/horizons.js';
import { ema, EMA_COLORS } from './engine/svgchart.js';

const $ = (id) => document.getElementById(id);
const rd = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* нет места */ } };
const cfg = () => ({ ...IDEA_DEFAULTS, ...(rd('ig_tgi') || {}), hz: { ...IDEA_DEFAULTS.hz, ...((rd('ig_tgi') || {}).hz || {}) } });
const tg = () => ({ ...(rd('tg_cfg') || {}), ...(rd('ig_tg') || {}) });
const ready = () => { const t = tg(); return validToken(t.token) && validChat(t.chat); };
const say = (ok, text) => wr('tgi_last', { at: Date.now(), ok, text });
const done = {};
let busy = false;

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

// График на реальных свечах основного таймфрейма: вход, стоп, тейк, опорный свинг и скользящие средние ядра.
function chart(r) {
  const all = r.main || [], cs = all.slice(-90), W = 900, H = 520, L = 12, R = 120, T = 36, B = 20;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), sup = r.structure && r.structure.support, lv = [r.price, r.stop, r.tp, sup].filter((x) => Number.isFinite(+x));
  const hi = Math.max(...cs.map((c) => c.h), ...lv), lo = Math.min(...cs.map((c) => c.l), ...lv), pad = (hi - lo) * 0.06, y = (v) => T + ((hi + pad - v) / (hi - lo + 2 * pad)) * (H - T - B), step = (W - L - R) / Math.max(cs.length, 1);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#111'; g.font = 'bold 18px sans-serif'; g.fillText(`${r.name} ${r.dir === 'long' ? 'Long' : 'Short'} · ${r.mainTf} · ${HZ_NAME[r.horizon] || ''}`, L, 24);
  cs.forEach((c, i) => { const x = L + i * step + step / 2, up = c.c >= c.o; g.strokeStyle = g.fillStyle = up ? '#2e7d32' : '#c62828'; g.beginPath(); g.moveTo(x, y(c.h)); g.lineTo(x, y(c.l)); g.stroke(); const a = y(Math.max(c.o, c.c)), b = y(Math.min(c.o, c.c)); g.fillRect(x - Math.max(step * 0.35, 1), a, Math.max(step * 0.7, 2), Math.max(b - a, 1)); });
  const periods = emaPeriods(r), closes = all.map((c) => c.c);
  if (periods.length) {
    g.save(); g.beginPath(); g.rect(L, T, W - L - R, H - T - B); g.clip(); g.lineWidth = 1.6; g.setLineDash([]);
    periods.forEach((p, k) => {
      g.strokeStyle = EMA_COLORS[k % EMA_COLORS.length]; g.beginPath();
      let on = false;
      ema(closes, p).slice(-cs.length).forEach((v, i) => { if (v === null) return; const x = L + i * step + step / 2; if (on) g.lineTo(x, y(v)); else { g.moveTo(x, y(v)); on = true; } });
      g.stroke();
    });
    g.restore();
    g.font = 'bold 13px sans-serif';
    let lx = W - R + 20;
    for (let k = periods.length - 1; k >= 0; k--) { const t = `EMA ${periods[k]}`; lx -= g.measureText(t).width; g.fillStyle = EMA_COLORS[k % EMA_COLORS.length]; g.fillText(t, lx, 24); lx -= 12; }
  }
  const line = (v, col, label, dash) => { if (!Number.isFinite(+v)) return; g.strokeStyle = g.fillStyle = col; g.setLineDash(dash ? [6, 5] : []); g.lineWidth = 1.5; g.beginPath(); g.moveTo(L, y(v)); g.lineTo(W - R + 6, y(v)); g.stroke(); g.setLineDash([]); g.font = '13px sans-serif'; g.fillText(`${label} ${px(v)}`, W - R + 8, y(v) + 4); };
  line(r.tp, '#2e7d32', 'Тейк'); line(r.price, '#1565c0', 'Вход'); line(r.stop, '#c62828', 'Стоп'); line(sup, '#6d4c41', 'Опора', true);
  g.fillStyle = '#666'; g.font = '12px sans-serif'; g.fillText('Учебный расчёт на реальных свечах, не рекомендация', L, H - 5);
  return new Promise((res) => cv.toBlob(res, 'image/png'));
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
  const c = card(idea, { place, news: newsLines, now }), t = tg();
  let msgId = null;
  try {
    const blob = await chart(idea.r);
    const m = await call('sendPhoto', form({ chat_id: t.chat.trim(), photo: blob, caption: c.caption }));
    msgId = m.message_id;
  } catch (e) { say(false, 'график не отправлен: ' + e.message); }
  const m2 = await call('sendMessage', form({ chat_id: t.chat.trim(), text: c.text, reply_to_message_id: msgId, disable_web_page_preview: 'true' }));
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
    const id = await send(idea, ideas.indexOf(idea) + 1, extra[idea.key].lines, now);
    sent[idea.key] = { at: now, tier: idea.tier, hz, msgId: id, stale: false }; n++;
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
    if (force || n) say(true, any ? (n ? `отправлено идей: ${n}` : found ? 'новых идей нет (пауза повтора)' : 'качественных сигналов нет') : 'нет результатов «Общего анализа»: запустите просмотр');
  } catch (e) { say(false, e.message); } finally { busy = false; draw(); }
}

function draw() {
  const box = $('tgiBox');
  if (!box) return;
  const o = cfg(), last = rd('tgi_last');
  box.innerHTML = `<details><summary><b>Лучшие идеи в Telegram</b> <span class="hint">${o.on ? 'включены' : 'выключены'}</span></summary>
  <p class="hint">Раз в проход просмотра в чат уходят до ${o.max} лучших идей: график со входом, стопом, тейком и опорой, оценка качества 0–100 (это не вероятность), история этого актива на таких сигналах, новости, план и расчёт на суммы. «Топ» проходит жёсткие критерии и считается с коэффициентом ×1,5. Если сигнал пропал, карточка помечается устаревшей. Работает, пока страница открыта; токен и чат берутся из блока «Telegram».</p>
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
  setInterval(() => { if (cfg().on && !document.hidden) run(false); }, 60000);
}
