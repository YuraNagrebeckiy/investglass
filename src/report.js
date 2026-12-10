// Кнопка «Собрать отчёт» в настройках: собирает сведения о версии, источниках данных, копиях, хранилище и ошибках
// в один текст. Значения из хранилища (пароли, токены, заметки) в отчёт не попадают, только имена ключей и размеры.
// Каждый раздел собирается отдельно: если один упал или завис, остальные всё равно попадают в отчёт.
// Нажатия ловятся одним обработчиком на весь документ: он не зависит от того, перерисовывалось ли окно настроек.
import { rsi } from './engine/indicators.js';
import { riskPlan } from './engine/risk.js';
import * as signal from './engine/signal.js';
import * as netmod from './data/net.js';
import * as journal from './journal.js';

export const BUTTON_VERSION = 'v3';
const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);
const SECRET_KEY = /(tok|pass|pwd|secret|key|auth)/i;

export const mask = (s) => String(s ?? '').replace(/[A-Za-z0-9_-]{28,}/g, '[скрыто]').slice(0, 400);
const fmtD = (d) => { const t = typeof d === 'number' ? d : Date.parse(d); return Number.isFinite(t) ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—'; };
const num = (x, d = 4) => (Number.isFinite(+x) ? String(+(+x).toFixed(d)) : '—');

const errs = [];
const push = (kind, msg) => { errs.push(`${new Date().toISOString().slice(11, 19)} ${kind}: ${mask(msg)}`); if (errs.length > 30) errs.shift(); };
if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => push('error', `${e.message} (${String(e.filename || '').split('/').pop()}:${e.lineno})`));
  window.addEventListener('unhandledrejection', (e) => push('promise', e.reason && e.reason.message ? e.reason.message : e.reason));
  const ce = console.error;
  console.error = (...a) => { try { push('console', a.map(String).join(' ')); } catch { /* ignore */ } ce.apply(console, a); };
}

export function storageSummary(st) {
  const rows = []; let total = 0;
  for (let i = 0; i < st.length; i++) {
    const k = st.key(i); const v = st.getItem(k) || '';
    total += k.length + v.length;
    rows.push({ key: k, size: v.length, secret: SECRET_KEY.test(k) });
  }
  rows.sort((a, b) => b.size - a.size);
  return { count: rows.length, total, top: rows.slice(0, 15).map((r) => `${r.key}${r.secret ? ' (значение скрыто)' : ''}: ${r.size}`) };
}

export function selfChecks() {
  const flat = Array.from({ length: 40 }, () => 100);
  const c33 = Array.from({ length: 33 }, (_, i) => ({ t: i, o: 100 + i, h: 101 + i, l: 99 + i, c: 100 + i }));
  const ok = riskPlan({ direction: 'long', entry: 100, atr: 2, equity: 1000 });
  const bad = riskPlan({ direction: 'long', entry: 100, atr: 2, equity: -5 });
  return [
    ['RSI плоского ряда равен 50', rsi(flat).at(-1) === 50, rsi(flat).at(-1)],
    ['riskPlan: обычный план, объём > 0', ok.qty > 0 && !ok.invalid, num(ok.qty)],
    ['riskPlan: отрицательный капитал отклоняется', bad.invalid === true && bad.qty === 0, bad.reason || '—'],
    ['signal: минимум свечей 50', typeof signal.minBars === 'function' && signal.minBars() === 50, typeof signal.minBars === 'function' ? signal.minBars() : 'нет minBars'],
    ['signal: 33 свечи дают «нет данных»', signal.evaluate({ '1d': c33 }, 'long', 'mid').reason === 'нет данных', '—'],
    ['journal: resultOf доступна', typeof journal.resultOf === 'function', '—'],
    ['net: свой прокси (viaOwn) доступен', typeof netmod.viaOwn === 'function', '—'],
  ];
}

async function ping(url, ms = 8000) {
  const c = new AbortController(), t0 = Date.now(), tm = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, cache: 'no-store' });
    return { ok: r.ok, status: r.status, ms: Date.now() - t0, text: r.ok ? await r.text().catch(() => '') : '' };
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - t0, err: e.name === 'AbortError' ? `нет ответа за ${ms / 1000} с` : `${e.name}: ${mask(e.message)}` };
  } finally { clearTimeout(tm); }
}

async function step(out, name, fn) {
  try { await fn(); } catch (e) { out.failures.push(`${name}: ${mask(e && e.message)}`); }
}

export async function collect(env = {}, progress = () => {}) {
  const w = typeof window !== 'undefined' ? window : {}, nav = typeof navigator !== 'undefined' ? navigator : {};
  const out = { when: Date.now(), failures: [], checks: [], sources: [], copies: [], journal: { total: 0, closed: 0, last: [] }, net: { via: '—', bad: [], dead: [], fails: {} }, proxy: 'неизвестно', status: null, storage: null, errors: [] };
  await step(out, 'сведения о браузере', async () => {
    Object.assign(out, { page: String(w.location ? w.location.origin + w.location.pathname : ''), ua: mask(nav.userAgent || ''), lang: nav.language || '', tz: Intl.DateTimeFormat().resolvedOptions().timeZone, online: nav.onLine, conn: nav.connection ? `${nav.connection.effectiveType || ''}` : '', screen: w.screen ? `${w.screen.width}x${w.screen.height}` : '' });
  });
  await step(out, 'проверка версии кода', async () => { out.checks = selfChecks(); });
  await step(out, 'состояние сети приложения', async () => { out.net = { via: netmod.net.via, bad: Object.keys(netmod.net.bad), dead: Object.keys(netmod.net.dead), fails: netmod.net.fails }; });
  await step(out, 'хранилище', async () => { out.storage = env.storage ? storageSummary(env.storage) : null; });
  await step(out, 'журнал', async () => {
    const rec = journal.all();
    out.journal = { total: rec.length, closed: rec.filter((r) => r.status === 'closed').length, last: rec.slice(0, 10).map((r) => { const res = r.status === 'closed' ? journal.resultOf(r) : null; return `${fmtD(r.ts)} ${r.market} ${r.symbol} ${r.dir} вход ${num(r.price)} стоп ${num(r.stop)} тейк ${num(r.tp)} объём ${num(r.qty)} капитал ${num(r.equity, 0)} ${r.status}${res ? ` итог ${num(res.net, 2)} ${res.cur} (${num(res.pctEquity, 2)}% капитала)` : ''}`; }) };
  });
  progress('проверяю источники и копии данных…');
  const MOEX = 'https://iss.moex.com/iss/index.json?iss.meta=off';
  const OKXT = 'https://openapi.okx.com/api/v5/public/time';
  const run = Promise.all([
    step(out, 'источники', async () => {
      const proxyCfg = await fetch('config/proxy.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
      const proxy = proxyCfg && /^https:\/\//.test(proxyCfg.url || '') ? proxyCfg.url.replace(/\/+$/, '') : '';
      out.proxy = proxy ? 'задан' : 'не задан';
      const targets = [['Мосбиржа напрямую', MOEX], ['OKX openapi', OKXT], ['OKX www', 'https://www.okx.com/api/v5/public/time'], ['Binance зеркало', 'https://data-api.binance.vision/api/v3/ping'], ['ЦБ зеркало', 'https://www.cbr-xml-daily.ru/daily_json.js']];
      if (proxy) targets.push(['Прокси → Мосбиржа', `${proxy}/?url=${encodeURIComponent(MOEX)}`], ['Прокси → OKX', `${proxy}/?url=${encodeURIComponent(OKXT)}`]);
      out.sources = await Promise.all(targets.map(async ([n, u]) => { const r = await ping(u); return { n, ok: r.ok, status: r.status, ms: r.ms, err: r.err }; }));
    }),
    step(out, 'копии данных', async () => {
      out.copies = await Promise.all(['crypto', 'stocks', 'funds', 'metals'].map(async (k) => {
        const r = await ping(`data/market-${k}.json`, 12000);
        let j = null; try { j = JSON.parse(r.text); } catch { /* not json */ }
        return { k, ok: r.ok && !!j, updated: j && j.updated, items: j && Array.isArray(j.list) ? j.list.length : null, candles: j && j.candles ? Object.keys(j.candles).length : null, err: r.err };
      }));
    }),
    step(out, 'журнал обновления', async () => { const st = await ping('data/market-status.json'); try { out.status = JSON.parse(st.text); } catch { out.status = null; } }),
  ]);
  let tm;
  const deadline = new Promise((res) => { tm = setTimeout(() => { out.failures.push(`сбор остановлен по времени (${(env.deadline || 40000) / 1000} с), отчёт неполный`); res(); }, env.deadline || 40000); });
  await Promise.race([run, deadline]);
  clearTimeout(tm);
  out.errors = errs.slice();
  return out;
}

export function formatReport(d) {
  const L = [], A = (x) => (Array.isArray(x) ? x : []);
  L.push(`ОТЧЁТ INVESTGLASS ${BUTTON_VERSION}, ${fmtD(d.when)}`);
  L.push(`Страница: ${d.page || '—'}`, `Браузер: ${d.ua || '—'}`, `Язык ${d.lang || '—'}, пояс ${d.tz || '—'}, экран ${d.screen || '—'}, сеть ${d.conn || '—'}${d.online === false ? ', офлайн' : ''}`);
  L.push('', 'ПРОВЕРКА ВЕРСИИ КОДА (OK значит, что в приложении работает новая версия расчётов)');
  for (const [n, ok, det] of A(d.checks)) L.push(`${ok ? 'OK ' : 'НЕТ'} ${n}: ${det}`);
  if (!A(d.checks).length) L.push('не собрано');
  L.push('', `ИСТОЧНИКИ (свой прокси: ${d.proxy})`);
  for (const s of A(d.sources)) L.push(`${s.ok ? 'OK ' : 'НЕТ'} ${s.n}: ${s.ok ? s.status : s.err || `ошибка ${s.status}`} (${s.ms} мс)`);
  if (!A(d.sources).length) L.push('не собрано');
  const nt = d.net || { via: '—', bad: [], dead: [] };
  L.push(`Последний путь запроса: ${nt.via}; были сбои: ${A(nt.bad).join(', ') || 'нет'}; недоступны: ${A(nt.dead).join(', ') || 'нет'}`);
  L.push('', 'КОПИИ ДАННЫХ В РЕПОЗИТОРИИ');
  for (const c of A(d.copies)) L.push(`${c.ok ? 'OK ' : 'НЕТ'} ${c.k}: обновлено ${fmtD(c.updated)}, активов ${c.items ?? '—'}, рядов свечей ${c.candles ?? '—'}${c.err ? ', ' + c.err : ''}`);
  if (!A(d.copies).length) L.push('не собрано');
  if (d.status) L.push(`Последний запуск обновления: ${fmtD(d.status.updated)}`, ...A(d.status.log).slice(0, 12).map((x) => '  ' + mask(x)));
  if (d.storage) L.push('', `ХРАНИЛИЩЕ: ключей ${d.storage.count}, символов ${d.storage.total}`, ...A(d.storage.top).map((x) => '  ' + x));
  const j = d.journal || { total: 0, closed: 0, last: [] };
  L.push('', `ЖУРНАЛ: записей ${j.total}, закрытых ${j.closed}`, ...A(j.last).map((x) => '  ' + x));
  L.push('', `ОШИБКИ С МОМЕНТА ОТКРЫТИЯ (${A(d.errors).length})`, ...(A(d.errors).length ? d.errors : ['нет']));
  if (A(d.failures).length) L.push('', 'СБОИ ПРИ СБОРЕ ОТЧЁТА', ...d.failures);
  return L.join('\n');
}

const st = (t) => { const e = $('repSt'); if (e) e.textContent = t; };

async function copyReport() {
  const tx = $('repTx'); if (!tx) return;
  tx.focus(); tx.select();
  try { await navigator.clipboard.writeText(tx.value); st('Скопировано. Вставьте в чат (Ctrl+V).'); }
  catch { try { document.execCommand('copy'); st('Скопировано. Вставьте в чат (Ctrl+V).'); } catch { st('Не удалось скопировать: нажмите в поле, Ctrl+A, затем Ctrl+C.'); } }
}

let busy = false;
async function runReport() {
  if (busy) return;
  busy = true;
  const go = $('repGo');
  st('Кнопка нажата, собираю отчёт: до 40 секунд…');
  if (go) { go.disabled = true; go.textContent = 'Собираю…'; }
  try {
    let storage = null; try { storage = localStorage; } catch { /* нет доступа */ }
    const d = await collect({ storage }, st);
    const tx = $('repTx');
    if (tx) { tx.value = formatReport(d); tx.style.display = 'block'; }
    const cp = $('repCopy'); if (cp) cp.hidden = false;
    await copyReport();
  } catch (e) { st('Ошибка сбора: ' + mask(e && e.message)); }
  const g2 = $('repGo'); if (g2) { g2.disabled = false; g2.textContent = 'Собрать отчёт ещё раз'; }
  busy = false;
}

function mount() {
  const w = $('cfgData');
  if (!w || $('repBox')) return;
  const b = document.createElement('div');
  b.id = 'repBox';
  b.innerHTML = '<h3>Отчёт для разработчика</h3><p class="hint">Одна кнопка собирает версию кода, проверку источников, возраст копий данных, размер хранилища, последние записи журнала и ошибки. Пароли, токены и тексты заметок в отчёт не попадают. Вставьте отчёт в чат целиком.</p><button type="button" class="btn sm" id="repGo">Собрать отчёт</button> <p id="repSt" class="hint" role="status"></p><textarea id="repTx" rows="8" readonly style="display:none;width:100%;margin-top:8px"></textarea><div class="row"><button type="button" class="btn sm ghost" id="repCopy" hidden>Скопировать</button></div>';
  w.appendChild(b);
  st(`Версия кнопки ${BUTTON_VERSION}: обработчик подключён, можно нажимать.`);
}

if (typeof document !== 'undefined') {
  // Один обработчик на всём документе, в фазе перехвата: срабатывает раньше остальных и переживает перерисовку окна настроек.
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('#repGo, #repCopy') : null;
    if (!t) return;
    if (t.id === 'repGo') runReport(); else copyReport();
  }, true);
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  mount();
}
