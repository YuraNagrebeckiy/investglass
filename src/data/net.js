import '../netguide.js';

// Запрос JSON с несколькими путями: прямые адреса наперегонки, затем шлюз через Google Таблицу, затем публичные прокси.
const PROXIES = [
  (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  (u) => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u),
];
export const net = { via: 'напрямую', proxyFirst: false, pi: 0, dead: {}, hint: '' };
const ALT = { 'www.okx.com': ['openapi.okx.com', 'www.okx.com'] };
const bad = {};

const prof = () => localStorage.getItem('ig_user') || '';
const tok = () => sessionStorage.getItem('cloud_tok') || localStorage.getItem('cloud_tok');
let cfgP = null;
const cfg = () => (cfgP ||= fetch('config/sheets.json', { cache: 'no-store' }).then((r) => r.json()).then((c) => (c && c.url ? c : null)).catch(() => null));
const emit = (d) => { try { window.dispatchEvent(new CustomEvent('ig:net', { detail: d })); } catch { /* no window */ } };

async function once(url, ms, signal) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  if (signal) signal.addEventListener('abort', () => c.abort());
  try {
    const r = await fetch(url, { signal: c.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return JSON.parse(await r.text());
  } finally { clearTimeout(t); }
}

function race(urls, ms, validate, stagger = 300) {
  const ctl = new AbortController(), t0 = Date.now(), timers = [];
  return new Promise((resolve, reject) => {
    let left = urls.length;
    urls.forEach((u, i) => timers.push(setTimeout(() => {
      once(u, ms, ctl.signal)
        .then((j) => { if (validate && !validate(j)) throw new Error('неожиданный ответ'); timers.forEach(clearTimeout); ctl.abort(); resolve({ j, u }); })
        .catch((e) => { if (--left === 0) reject(Object.assign(new Error(e.name === 'AbortError' ? 'нет ответа' : e.message), { fast: Date.now() - t0 < 2500 })); });
    }, i * stagger)));
  });
}

const queue = [];
let qt = 0;
function relay(url) {
  return new Promise((resolve, reject) => {
    queue.push({ url, resolve, reject });
    if (queue.length >= 12) flush(); else if (!qt) qt = setTimeout(flush, 60);
  });
}
async function flush() {
  clearTimeout(qt); qt = 0;
  const batch = queue.splice(0, 12);
  if (!batch.length) return;
  if (queue.length) qt = setTimeout(flush, 0);
  try {
    const c = await cfg();
    if (!c || !tok() || !prof()) throw new Error('шлюз недоступен: войдите в аккаунт с облаком');
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 40000);
    let j;
    try {
      const r = await fetch(c.url, { method: 'POST', body: JSON.stringify({ a: 'px', n: prof(), t: tok(), urls: batch.map((b) => b.url) }), redirect: 'follow', signal: ctl.signal });
      j = await r.json();
    } finally { clearTimeout(t); }
    if (!j.ok) throw new Error(j.err === 'auth' ? 'шлюз: неверный вход' : j.err === 'limit' ? 'шлюз: лимит запросов, подождите несколько минут' : j.err === 'bad' ? 'шлюз: обновите скрипт таблицы до новой версии' : 'шлюз: ' + (j.err || 'ошибка'));
    batch.forEach((b, i) => {
      const x = j.res && j.res[i];
      if (x && x.s === 200 && x.b) { try { b.resolve(JSON.parse(x.b)); } catch { b.reject(new Error('шлюз вернул не JSON')); } } else b.reject(new Error('шлюз: источник ответил ' + (x ? x.s : 'пусто')));
    });
  } catch (e) { const m = e.name === 'AbortError' ? new Error('шлюз не ответил за 40 с') : e.name === 'TypeError' ? new Error('шлюз: таблица недоступна с этого подключения') : e; batch.forEach((b) => b.reject(m)); }
}

export async function getJson(url, { timeout = 7000, validate, proxyMs = 5000 } = {}) {
  const host = new URL(url).host, errs = [];
  let directFailed = false;
  if (!(bad[host] && Date.now() < bad[host].until)) {
    const urls = (ALT[host] || [host]).map((h) => url.replace(host, h));
    try {
      const r = await race(urls, timeout, validate);
      delete bad[host]; net.via = r.u.includes('openapi.') ? 'напрямую (openapi)' : 'напрямую'; net.hint = '';
      return r.j;
    } catch (e) {
      const b = (bad[host] ||= { n: 0, until: 0 });
      b.n++; if (b.n >= 2) b.until = Date.now() + 3 * 60e3;
      directFailed = true; errs.push('напрямую: ' + e.message);
      emit({ host, stage: 'direct', kind: e.fast ? 'reset' : 'timeout' });
    }
  } else { directFailed = true; errs.push('напрямую: пропущено после недавних сбоев'); }
  try {
    const j = await relay(url);
    if (validate && !validate(j)) throw new Error('шлюз: неожиданный ответ');
    net.via = 'через шлюз таблицы'; net.hint = 'шлюз';
    if (directFailed) emit({ host, stage: 'relay-ok', kind: 'relay' });
    return j;
  } catch (e) { errs.push(e.message); }
  for (const [i, p] of PROXIES.entries()) {
    try {
      const j = await once(p(url), proxyMs);
      if (validate && !validate(j)) throw new Error('неожиданный ответ');
      net.via = 'через прокси ' + (i + 1); net.hint = 'прокси';
      return j;
    } catch (e) { errs.push('прокси ' + (i + 1) + ': ' + (e.name === 'AbortError' ? 'нет ответа' : e.message)); }
  }
  emit({ host, stage: 'all-failed', kind: 'failed' });
  throw new Error(host + ' недоступен. ' + errs.join('; '));
}
