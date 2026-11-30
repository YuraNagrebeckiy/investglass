const PROXIES = [
  (u) => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
  (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  (u) => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u),
  (u) => 'https://thingproxy.freeboard.io/fetch/' + u,
];
const HOLD = 60000, LIMIT = 3;
export const net = { via: 'напрямую', fails: {} };

function timed(url, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  return fetch(url, { signal: c.signal }).finally(() => clearTimeout(t));
}
async function one(url, ms) {
  const r = await timed(url, ms);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  try { return JSON.parse(await r.text()); } catch { throw new Error('ответ не в формате JSON'); }
}
const why = (e) => (!e ? 'нет ответа' : e.name === 'AbortError' ? 'нет ответа в срок' : /^HTTP|JSON|ответ/.test(e.message) ? e.message : 'соединение не удалось');

// Все адреса опрашиваются одновременно, берётся первый подошедший ответ.
function race(tasks) {
  return new Promise((resolve, reject) => {
    let left = tasks.length, last = null;
    if (!left) { reject(new Error('нет адресов')); return; }
    tasks.forEach((t) => t.run().then((j) => resolve({ j, name: t.name }), (e) => { last = e; if (--left === 0) reject(last); }));
  });
}

export function breaker(host) {
  const f = net.fails[host];
  return f && f.n >= LIMIT && Date.now() - f.t < HOLD ? Math.ceil((HOLD - (Date.now() - f.t)) / 1000) : 0;
}

export async function getJson(url, { timeout = 7000, validate, proxyMs = 9000, alts = [], proxies = true, hint = '' } = {}) {
  const host = new URL(url).host, wait = breaker(host);
  if (wait) throw new Error(`${host}: источник не отвечает, следующая попытка через ${wait} с. ${hint}`.trim());
  const mk = (u, ms, name) => ({ name, run: async () => { const j = await one(u, ms); if (validate && !validate(j)) throw new Error('неожиданный ответ'); return j; } });
  const ok = (r) => { delete net.fails[host]; net.via = r.name; return r.j; };
  let last = null;
  try { return ok(await race([url, ...alts].map((u, i) => mk(u, timeout, i ? 'запасной адрес' : 'напрямую')))); } catch (e) { last = e; }
  if (proxies) { try { return ok(await race(PROXIES.map((p, i) => mk(p(url), proxyMs, 'через прокси ' + (i + 1))))); } catch (e) { last = e; } }
  const f = net.fails[host] || { n: 0, t: 0 };
  net.fails[host] = { n: f.n + 1, t: Date.now() };
  throw new Error(`${host}: ${why(last)}. ${hint}`.trim());
}
