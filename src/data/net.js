import { relayJson, logged } from './copy.js';

const PROX = [
  (u) => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u),
  (u) => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
];
const RELAY_OK = new Set(['www.okx.com', 'openapi.okx.com', 'data-api.binance.vision', 'api.binance.com', 'api.bybit.com', 'iss.moex.com', 'www.cbr-xml-daily.ru']);
export const net = { via: 'напрямую', proxyFirst: false, pi: 0, dead: {} };
const MK = 'net_route_v1';
let memo = {};
try { memo = JSON.parse(localStorage.getItem(MK)) || {}; } catch { memo = {}; }
const save = () => { try { localStorage.setItem(MK, JSON.stringify(memo)); } catch { /* quota */ } };
const kindOf = (e) => e.kind || (e.name === 'AbortError' ? 'timeout' : 'net');
const short = (e) => ({ timeout: 'нет ответа', net: 'соединение не удалось', http: e.message, html: 'пришла страница вместо данных' }[kindOf(e)] || e.message);

export const routeInfo = () => memo;
export function resetNet() { memo = {}; net.dead = {}; save(); }

async function fetchJson(url, ctl, ms) {
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw Object.assign(new Error('ответ ' + r.status), { kind: 'http' });
    const txt = await r.text();
    try { return JSON.parse(txt); } catch { throw Object.assign(new Error('вместо данных пришла страница'), { kind: 'html' }); }
  } finally { clearTimeout(t); }
}

function explain(host, errs) {
  const kinds = errs.map((x) => kindOf(x.e));
  let text;
  if (/moex\.com$/.test(host)) text = 'Мосбиржа не открылась с этого подключения. Если Safari при открытии iss.moex.com просит подтвердить сертификат, установите сертификаты Минцифры (Настройки → «Проверка путей» → «Сертификаты»). Другие варианты: VPN или копия из таблицы.';
  else if (kinds.every((k) => k === 'timeout')) text = host + ' не отвечает: канал перегружен или адрес закрыт.';
  else if (kinds.includes('html')) text = host + ' вернул страницу вместо данных (проверка браузера, блокировка или сертификат).';
  else text = host + ' недоступен с вашего подключения: адрес закрыт провайдером или нет сети.';
  const e = new Error(text);
  e.kind = kinds.includes('html') ? 'html' : kinds.every((k) => k === 'timeout') ? 'timeout' : 'net';
  e.details = errs.map((x) => `${x.n}: ${short(x.e)}`);
  return e;
}

// Параллельная «гонка» маршрутов: напрямую, запасной адрес, ваша таблица (шлюз), публичные прокси. Побеждает первый корректный ответ.
export function getJson(url, o = {}) {
  const { timeout = 7000, validate, proxyMs = 9000, alts = [], routes = 'all' } = o;
  const host = new URL(url).host, now = Date.now(), m = memo[host] || {};
  if (m.until && now < m.until && !o.force) {
    const e = new Error(host + ' временно отключён после серии сбоев, повтор через ' + Math.ceil((m.until - now) / 1000) + ' с');
    e.kind = 'circuit';
    return Promise.reject(e);
  }
  const cands = [{ n: 'напрямую', d: 0, run: (c) => fetchJson(url, c, timeout) }];
  alts.forEach((a, i) => cands.push({ n: 'запасной адрес', d: 250 + i * 250, run: (c) => fetchJson(a, c, timeout) }));
  if (routes === 'all') {
    if (RELAY_OK.has(host) && logged()) cands.push({ n: 'через вашу таблицу', d: 1500, run: (c) => relayJson(url, c.signal) });
    PROX.forEach((p, i) => cands.push({ n: 'через прокси ' + (i + 1), d: 3500 + i * 500, i, run: (c) => fetchJson(p(url), c, proxyMs) }));
  }
  if (m.best && now - m.ok < 30 * 60e3) {
    const b = cands.find((c) => c.n === m.best);
    if (b) cands.forEach((c) => { c.d = c === b ? 0 : Math.max(c.d, 1200); });
  }
  cands.sort((a, b) => a.d - b.d);
  return new Promise((resolve, reject) => {
    let done = false, left = cands.length;
    const errs = [], ctls = [], timers = [], t0 = Date.now();
    const end = (ok, v, c) => {
      if (done) return;
      done = true; timers.forEach(clearTimeout); ctls.forEach((x) => x.abort());
      if (ok) {
        net.via = c.n; net.proxyFirst = c.i !== undefined; if (c.i !== undefined) net.pi = c.i;
        delete net.dead[host]; memo[host] = { best: c.n, ok: Date.now(), fails: 0 }; save();
        resolve(v);
      } else {
        const f = ((memo[host] || {}).fails || 0) + 1;
        const until = f >= 2 ? Date.now() + Math.min(600e3, 30e3 * 2 ** (f - 2)) : 0;
        memo[host] = { ...(memo[host] || {}), fails: f, until }; if (until) net.dead[host] = until; save();
        reject(explain(host, errs));
      }
    };
    const go = (i) => {
      const c = cands[i];
      if (done || c.s) return;
      c.s = 1;
      const ctl = new AbortController(); ctls.push(ctl);
      Promise.resolve().then(() => c.run(ctl))
        .then((j) => { if (validate && !validate(j)) throw Object.assign(new Error('неожиданный ответ'), { kind: 'html' }); return j; })
        .then((j) => end(true, j, c), (e) => {
          if (done) return;
          errs.push({ n: c.n, e, ms: Date.now() - t0 });
          if (--left === 0) end(false); else { const nx = cands.findIndex((x) => !x.s); if (nx >= 0) go(nx); }
        });
    };
    cands.forEach((c, i) => timers.push(setTimeout(() => go(i), c.d)));
  });
}
