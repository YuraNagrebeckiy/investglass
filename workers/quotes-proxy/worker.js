// Прокси котировок InvestGlass для Cloudflare Workers.
// Принимает GET ?url=<адрес>, пропускает только перечисленные источники и пути, отвечает только вашему сайту (ALLOWED_ORIGINS).
// Прокси не хранит данные, не передаёт куки и заголовки пользователя.
const RULES = {
  'iss.moex.com': /^\/iss\//,
  'www.cbr-xml-daily.ru': /^\/(daily_json\.js|archive\/\d{4}\/\d{2}\/\d{2}\/daily_json\.js)$/,
  'openapi.okx.com': /^\/api\/v5\/market\//,
  'www.okx.com': /^\/api\/v5\/market\//,
  'data-api.binance.vision': /^\/api\/v3\//,
};
const MAX_BYTES = 5_000_000;

export function check(reqUrl, method, origin, allowed) {
  if (method !== 'GET' && method !== 'OPTIONS') return { status: 405, error: 'method not allowed' };
  if (!origin || !allowed.includes(origin)) return { status: 403, error: 'origin not allowed' };
  if (method === 'OPTIONS') return { ok: true, preflight: true };
  const raw = new URL(reqUrl).searchParams.get('url');
  if (!raw) return { status: 400, error: 'url is required' };
  let t;
  try { t = new URL(raw); } catch { return { status: 400, error: 'bad url' }; }
  if (t.protocol !== 'https:' || t.username || t.password || t.port) return { status: 400, error: 'bad url' };
  const rule = RULES[t.hostname];
  if (!rule || !rule.test(t.pathname)) return { status: 403, error: 'target not allowed' };
  return { ok: true, target: t.toString() };
}

const json = (status, error, headers = {}) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json', ...headers } });

export default {
  async fetch(req, env) {
    const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const origin = req.headers.get('Origin');
    const cors = origin && allowed.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    const c = check(req.url, req.method, origin, allowed);
    if (!c.ok) return json(c.status, c.error, cors);
    if (c.preflight) return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } });
    try {
      const up = await fetch(c.target, { method: 'GET', headers: { Accept: 'application/json', 'User-Agent': 'investglass-proxy' }, signal: AbortSignal.timeout(15000), cf: { cacheTtl: 20, cacheEverything: true } });
      const body = await up.arrayBuffer();
      if (body.byteLength > MAX_BYTES) return json(502, 'response too large', cors);
      return new Response(body, { status: up.status, headers: { 'Content-Type': up.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'public, max-age=20', ...cors } });
    } catch {
      return json(502, 'upstream unavailable', cors);
    }
  },
};
