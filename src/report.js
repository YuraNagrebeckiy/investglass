// Кнопка «Собрать отчёт» в настройках: собирает сведения о версии, источниках данных, копиях, хранилище и ошибках
// в один текст. Значения из хранилища (пароли, токены, заметки) в отчёт не попадают, только имена ключей и размеры.
import { rsi } from './engine/indicators.js';
import { riskPlan } from './engine/risk.js';
import * as signal from './engine/signal.js';
import * as netmod from './data/net.js';
import * as journal from './journal.js';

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

export async function collect(env = {}) {
  const w = typeof window !== 'undefined' ? window : {}, nav = typeof navigator !== 'undefined' ? navigator : {};
  const out = { when: Date.now(), page: String(w.location ? w.location.origin + w.location.pathname : ''), ua: mask(nav.userAgent || ''), lang: nav.language || '', tz: Intl.DateTimeFormat().resolvedOptions().timeZone, online: nav.onLine, conn: nav.connection ? `${nav.connection.effectiveType || ''}` : '', screen: w.screen ? `${w.screen.width}x${w.screen.height}` : '' };
  out.checks = selfChecks();
  out.net = { via: netmod.net.via, bad: Object.keys(netmod.net.bad), dead: Object.keys(netmod.net.dead), fails: netmod.net.fails };
  const proxyCfg = await fetch('config/proxy.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  const proxy = proxyCfg && /^https:\/\//.test(proxyCfg.url || '') ? proxyCfg.url.replace(/\/+$/, '') : '';
  out.proxy = proxy ? 'задан' : 'не задан';
  const MOEX = 'https://iss.moex.com/iss/index.json?iss.meta=off';
  const targets = [
    ['Мосбиржа напрямую', MOEX], ['OKX openapi', 'https://openapi.okx.com/api/v5/public/time'], ['OKX www', 'https://www.okx.com/api/v5/public/time'],
    ['Binance зеркало', 'https://data-api.binance.vision/api/v3/ping'], ['ЦБ зеркало', 'https://www.cbr-xml-daily.ru/daily_json.js'],
  ];
  if (proxy) targets.push(['Прокси → Мосбиржа', `${proxy}/?url=${encodeURIComponent(MOEX)}`], ['Прокси → OKX', `${proxy}/?url=${encodeURIComponent('https://openapi.okx.com/api/v5/public/time')}`]);
  out.sources = await Promise.all(targets.map(async ([n, u]) => { const r = await ping(u); return { n, ok: r.ok, status: r.status, ms: r.ms, err: r.err }; }));
  out.copies = [];
  for (const k of ['crypto', 'stocks', 'funds', 'metals']) {
    const r = await ping(`data/market-${k}.json`, 15000);
    let j = null; try { j = JSON.parse(r.text); } catch { /* not json */ }
    out.copies.push({ k, ok: r.ok && !!j, updated: j && j.updated, items: j && j.list ? j.list.length : null, candles: j && j.candles ? Object.keys(j.candles).length : null, err: r.err });
  }
  const st = await ping('data/market-status.json'); try { out.status = JSON.parse(st.text); } catch { out.status = null; }
  out.storage = env.storage ? storageSummary(env.storage) : null;
  const rec = (() => { try { return journal.all(); } catch { return []; } })();
  out.journal = { total: rec.length, closed: rec.filter((r) => r.status === 'closed').length, last: rec.slice(0, 10).map((r) => { const res = r.status === 'closed' ? journal.resultOf(r) : null; return `${fmtD(r.ts)} ${r.market} ${r.symbol} ${r.dir} вход ${num(r.price)} стоп ${num(r.stop)} тейк ${num(r.tp)} объём ${num(r.qty)} капитал ${num(r.equity, 0)} ${r.status}${res ? ` итог ${num(res.net, 2)} ${res.cur} (${num(res.pctEquity, 2)}% капитала)` : ''}`; }) };
  out.errors = errs.slice();
  return out;
}

export function formatReport(d) {
  const L = [];
  L.push(`ОТЧЁТ INVESTGLASS v1, ${fmtD(d.when)}`);
  L.push(`Страница: ${d.page}`, `Браузер: ${d.ua}`, `Язык ${d.lang}, пояс ${d.tz}, экран ${d.screen}, сеть ${d.conn || '—'}${d.online === false ? ', офлайн' : ''}`);
  L.push('', 'ПРОВЕРКА ВЕРСИИ КОДА (OK значит, что в приложении работает новая версия расчётов)');
  for (const [n, ok, det] of d.checks) L.push(`${ok ? 'OK ' : 'НЕТ'} ${n}: ${det}`);
  L.push('', `ИСТОЧНИКИ (свой прокси: ${d.proxy})`);
  for (const s of d.sources) L.push(`${s.ok ? 'OK ' : 'НЕТ'} ${s.n}: ${s.ok ? s.status : s.err || `ошибка ${s.status}`} (${s.ms} мс)`);
  L.push(`Последний путь запроса: ${d.net.via}; были сбои: ${d.net.bad.join(', ') || 'нет'}; недоступны: ${d.net.dead.join(', ') || 'нет'}`);
  L.push('', 'КОПИИ ДАННЫХ В РЕПОЗИТОРИИ');
  for (const c of d.copies) L.push(`${c.ok ? 'OK ' : 'НЕТ'} ${c.k}: обновлено ${fmtD(c.updated)}, активов ${c.items ?? '—'}, рядов свечей ${c.candles ?? '—'}${c.err ? ', ' + c.err : ''}`);
  if (d.status) L.push(`Последний запуск обновления: ${fmtD(d.status.updated)}`, ...(d.status.log || []).slice(0, 12).map((x) => '  ' + mask(x)));
  if (d.storage) L.push('', `ХРАНИЛИЩЕ: ключей ${d.storage.count}, символов ${d.storage.total}`, ...d.storage.top.map((x) => '  ' + x));
  L.push('', `ЖУРНАЛ: записей ${d.journal.total}, закрытых ${d.journal.closed}`, ...d.journal.last.map((x) => '  ' + x));
  L.push('', `ОШИБКИ С МОМЕНТА ОТКРЫТИЯ (${d.errors.length})`, ...(d.errors.length ? d.errors : ['нет']));
  return L.join('\n');
}

function mount() {
  const w = $('cfgData');
  if (!w || $('repBox')) return;
  const b = document.createElement('div');
  b.id = 'repBox';
  b.innerHTML = '<h3>Отчёт для разработчика</h3><p class="hint">Одна кнопка собирает версию кода, проверку источников, возраст копий данных, размер хранилища, последние записи журнала и ошибки. Пароли, токены и тексты заметок в отчёт не попадают. Вставьте отчёт в чат целиком.</p><button class="btn sm" id="repGo">Собрать отчёт</button> <span id="repSt" class="hint"></span><textarea id="repTx" rows="8" readonly style="display:none;width:100%;margin-top:8px"></textarea><div class="row"><button class="btn sm ghost" id="repCopy" hidden>Скопировать</button></div>';
  w.appendChild(b);
  const copy = async () => {
    const tx = $('repTx'); tx.focus(); tx.select();
    try { await navigator.clipboard.writeText(tx.value); $('repSt').textContent = 'Скопировано. Вставьте в чат (Ctrl+V).'; }
    catch { try { document.execCommand('copy'); $('repSt').textContent = 'Скопировано. Вставьте в чат (Ctrl+V).'; } catch { $('repSt').textContent = 'Не удалось скопировать: нажмите в поле, Ctrl+A, затем Ctrl+C.'; } }
  };
  $('repGo').onclick = async () => {
    $('repGo').disabled = true; $('repSt').textContent = 'Собираю, 10–20 секунд…';
    try {
      const d = await collect({ storage: localStorage });
      const tx = $('repTx'); tx.value = formatReport(d); tx.style.display = 'block'; $('repCopy').hidden = false;
      await copy();
    } catch (e) { $('repSt').textContent = 'Ошибка сбора: ' + mask(e.message); }
    $('repGo').disabled = false;
  };
  $('repCopy').onclick = copy;
}
if (typeof document !== 'undefined') { new MutationObserver(mount).observe(document.body, { childList: true, subtree: true }); mount(); }
