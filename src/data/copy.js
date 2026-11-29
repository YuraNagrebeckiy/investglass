const cfgP = { p: null };
const cfg = () => (cfgP.p ||= fetch('config/sheets.json', { cache: 'no-store' }).then((r) => r.json()).then((c) => (c && c.url ? c : null)).catch(() => null));
const tok = () => sessionStorage.getItem('cloud_tok') || localStorage.getItem('cloud_tok');
const prof = () => localStorage.getItem('ig_user') || '';
export const logged = () => { try { const s = JSON.parse(sessionStorage.getItem('auth_session') || localStorage.getItem('auth_session')); return !!(s && s.name === prof() && tok()); } catch { return false; } };
export const hasCloud = async () => !!(await cfg());
export const auth = () => ({ n: prof(), t: tok() });

async function req(url, o, ms, outer) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  const on = () => c.abort();
  if (outer) outer.addEventListener('abort', on);
  try { return await fetch(url, { ...o, signal: c.signal }); } finally { clearTimeout(t); if (outer) outer.removeEventListener('abort', on); }
}

const memo = {};
// Копия рынка из Google Таблицы: { list, candles: { 'SBER|1d': [[t,o,h,l,c,v]] }, updated }.
export function sheetCopy(m) {
  if (memo[m] && Date.now() - memo[m].t < 120000) return memo[m].p;
  const p = (async () => {
    const c = await cfg();
    if (!c) throw new Error('Google Таблица не подключена');
    const r = await req(`${c.url}?a=pub&k=${m}`, { redirect: 'follow' }, 25000);
    let j;
    try { j = await r.json(); } catch { throw new Error('таблица отвечает старой версией скрипта'); }
    if (!j || !j.ok || !j.list || j.list.length < 5) throw new Error('в таблице пока нет копии этого рынка: её отправит устройство, где данные открываются');
    return j;
  })();
  memo[m] = { t: Date.now(), p };
  p.catch(() => { if (memo[m] && memo[m].p === p) delete memo[m]; });
  return p;
}

export async function putCopy(m, d) {
  const c = await cfg();
  if (!c) throw new Error('Google Таблица не подключена');
  const r = await req(c.url, { method: 'POST', body: JSON.stringify({ a: 'copyput', m, ...auth(), d }), redirect: 'follow' }, 90000);
  const j = await r.json();
  if (!j.ok) throw new Error({ auth: 'неверное имя или пароль облака', sanity: 'цены не прошли проверку', bad: 'неверные данные', locked: 'слишком много попыток, подождите 10 минут' }[j.err] || j.err || 'ошибка таблицы');
  delete memo[m];
  return j;
}

// Чтение открытого адреса через серверы Google (шлюз в вашей таблице). Только для вошедших, только из списка разрешённых адресов.
export async function relayJson(url, signal) {
  if (!logged()) throw new Error('шлюз доступен после входа в аккаунт');
  const c = await cfg();
  if (!c) throw new Error('таблица не подключена');
  const r = await req(c.url, { method: 'POST', body: JSON.stringify({ a: 'px', ...auth(), urls: [url] }), redirect: 'follow' }, 25000, signal);
  const j = await r.json();
  if (!j.ok) throw new Error(j.err === 'rate' ? 'лимит шлюза на час исчерпан' : 'шлюз: ' + (j.err || 'ошибка'));
  const x = j.results && j.results[0];
  if (!x || x.code !== 200) throw new Error('шлюз получил ответ ' + (x ? x.code : 'пустой'));
  try { return JSON.parse(x.body); } catch { throw Object.assign(new Error('вместо данных пришла страница'), { kind: 'html' }); }
}
