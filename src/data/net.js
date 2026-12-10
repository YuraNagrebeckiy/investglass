// Публичные прокси видят все запросы и могут подменить ответ, поэтому по умолчанию они выключены.
// Включаются вручную: localStorage ig_pubproxy = '1'. Основной запасной путь это собственный прокси из config/proxy.json.
const PUBLIC = [
  (u) => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
  (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
];
export const net = { via: 'напрямую', bad: {}, dead: {}, fails: {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CANCEL = 'cancelled';

const pubOn = () => { try { return localStorage.getItem('ig_pubproxy') === '1'; } catch { return false; } };
let cfgP = null;
const ownProxy = () => (cfgP ||= fetch('config/proxy.json', { cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : null))
  .then((c) => (c && typeof c.url === 'string' && /^https:\/\/[^/\s]+/.test(c.url) ? c.url.replace(/\/+$/, '') : null))
  .catch(() => null));
export const viaOwn = (base, u) => base + '/?url=' + encodeURIComponent(u);

export function reset(host) { delete net.bad[host]; delete net.dead[host]; net.fails[host] = 0; }
export function mark(host, ok) { if (ok) reset(host); else net.bad[host] = Date.now(); }

function request(url, ms, ctls) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  ctls.push(c);
  return fetch(url, { signal: c.signal })
    .then(async (r) => {
      if (!r.ok) { const e = new Error('HTTP ' + r.status); e.kind = 'http'; throw e; }
      return JSON.parse(await r.text());
    })
    .catch((e) => { if (!e.kind) e.kind = e.name === 'AbortError' ? 'timeout' : e.name === 'SyntaxError' ? 'format' : 'fail'; throw e; })
    .finally(() => clearTimeout(t));
}

// Запросы идут не по цепочке, а с небольшим сдвигом: сначала основной адрес, через 0,7 с запасной, затем собственный прокси.
// Побеждает первый успешный ответ, остальные отменяются. Если адрес не отвечал недавно, ожидание сокращается.
export async function getJson(url, { timeout = 7000, validate, proxyMs = 8000, alts = [], proxies = true } = {}) {
  const host = new URL(url).host;
  if (net.dead[host] && Date.now() < net.dead[host]) { const e = new Error(host + ': источник сейчас недоступен с вашего подключения'); e.kind = 'dead'; throw e; }
  const slow = !!net.bad[host] && Date.now() - net.bad[host] < 120000;
  const ms = slow ? Math.min(timeout, 3500) : timeout, ctls = [];
  let done = false;
  const steps = [url, ...alts].map((u, i) => ({ at: i * 700, name: i ? 'запасной адрес' : 'напрямую', url: u, ms }));
  if (proxies) {
    const own = await ownProxy(), base = slow ? 1000 : 1500, pms = slow ? 4000 : proxyMs;
    if (own) steps.push({ at: base, name: 'через свой прокси', url: viaOwn(own, url), ms: pms });
    if (pubOn()) PUBLIC.forEach((p, i) => steps.push({ at: base + (own ? 800 : 0) + i * 800, name: 'через публичный прокси ' + (i + 1) + ' (данные не проверены)', url: p(url), ms: pms }));
  }
  const runs = steps.map((s) => (async () => {
    if (s.at) await sleep(s.at);
    if (done) { const e = new Error(CANCEL); e.kind = CANCEL; throw e; }
    const j = await request(s.url, s.ms, ctls);
    if (validate && !validate(j)) { const e = new Error('неожиданный ответ'); e.kind = 'format'; throw e; }
    return { j, s };
  })());
  try {
    const { j, s } = await Promise.any(runs);
    done = true; ctls.forEach((c) => c.abort());
    net.via = s.name; reset(host);
    return j;
  } catch (agg) {
    done = true;
    const errs = (agg.errors || [agg]).filter((x) => x && x.kind !== CANCEL), kinds = new Set(errs.map((x) => x.kind));
    net.bad[host] = Date.now();
    net.fails[host] = (net.fails[host] || 0) + 1;
    if (net.fails[host] >= 3) net.dead[host] = Date.now() + 60000;
    const http = errs.find((x) => x.kind === 'http');
    const why = kinds.has('format') ? 'пришёл не тот ответ (страница проверки или ошибка сертификата)' : http && !kinds.has('fail') ? http.message : kinds.has('timeout') && !kinds.has('fail') ? 'нет ответа за ' + Math.round(ms / 1000) + ' с' : 'соединение не удалось (блокировка, сертификат или нет связи)';
    const e = new Error(host + ': ' + why); e.kind = [...kinds][0] || 'fail'; throw e;
  }
}
