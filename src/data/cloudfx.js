const unpack = (a) => a.map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }));
let cfgP = null, pubP = null, pubT = 0;
const memo = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cfg = () => (cfgP ||= fetch('config/sheets.json', { cache: 'no-store' }).then((r) => r.json()).then((c) => (c && c.url ? c : null)).catch(() => null));

async function tf(url, o, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...o, signal: c.signal }); } finally { clearTimeout(t); }
}
const readLocal = () => { try { return JSON.parse(localStorage.getItem('fxcloud_v1')); } catch { return null; } };
async function getPub(url) {
  const r = await tf(`${url}?a=pub`, { redirect: 'follow' }, 7000);
  const j = await r.json();
  if (!j || !j.ok) throw new Error('таблица ответила ошибкой');
  try { localStorage.setItem('fxcloud_v1', JSON.stringify({ t: Date.now(), j })); } catch { /* quota */ }
  return j;
}

function pub() {
  if (pubP && Date.now() - pubT < 20000) return pubP;
  pubT = Date.now();
  pubP = (async () => {
    const c = await cfg();
    if (!c) throw new Error('Google Таблица не подключена');
    let j = null, err = null;
    try { j = await getPub(c.url); } catch (e) { err = e; const l = readLocal(); if (l && l.j) j = l.j; }
    const stale = !j || !j.updated || Date.now() - Date.parse(j.updated) > 30 * 3600e3;
    if (stale && !err) {
      try { await tf(c.url, { method: 'POST', body: JSON.stringify({ a: 'pubrefresh' }), redirect: 'follow' }, 30000); j = await getPub(c.url); } catch (e) { err = err || e; }
    }
    if (!j) throw err || new Error('нет ответа таблицы');
    return j;
  })();
  pubP.catch(() => { pubP = null; });
  return pubP;
}

export async function sheetFx(code) {
  const j = await pub(), x = j.data && j.data[code];
  if (!x || !x.candles || x.candles.length < 60) throw new Error('в таблице пока нет курсов ' + code);
  const when = new Date(x.updated || j.updated).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
  return { candles: unpack(x.candles), source: `Google Таблица (${x.source}), данные от ${when}` };
}

const NAME = { stocks: 'акций', funds: 'фондов', crypto: 'крипты' };
const age = (j) => Date.now() - (Date.parse(j.updated) || 0);

// Копия из репозитория: файл data/market-<рынок>.json обновляет задание GitHub, он лежит рядом с приложением и открывается всегда.
async function repoRead(kind) {
  const r = await tf(`data/market-${kind}.json`, { cache: 'no-cache' }, 12000);
  if (!r.ok) throw new Error(`в репозитории пока нет копии ${NAME[kind] || kind}`);
  let j;
  try { j = await r.json(); } catch { throw new Error('файл копии в репозитории повреждён'); }
  if (!j || !j.list || j.list.length < 5) throw new Error('файл копии в репозитории пуст');
  j.src = 'репозиторий';
  return j;
}

async function sheetRead(kind) {
  const c = await cfg();
  if (!c) throw new Error('Google Таблица не подключена');
  let r;
  try { r = await tf(`${c.url}?a=pub&k=${kind}`, { redirect: 'follow' }, 25000); } catch (e) { throw new Error(e.name === 'AbortError' ? 'таблица не ответила за 25 с' : 'таблица не открывается с этой сети'); }
  let j;
  try { j = await r.json(); } catch { throw new Error('таблица отвечает старой версией скрипта: обновите развёртывание'); }
  if (!j || !j.ok || !j.list || j.list.length < 5) throw new Error(`в таблице пока нет копии ${NAME[kind] || kind}`);
  j.src = 'таблица';
  return j;
}

// Берём то, что пришло первым; если оно старше 8 часов, ждём ещё до 6 секунд и выбираем более свежее.
async function bestCopy(kind) {
  const tasks = [repoRead(kind), sheetRead(kind)], got = [];
  tasks.forEach((t) => t.then((v) => got.push(v), () => {}));
  let first;
  try { first = await Promise.any(tasks); } catch (agg) { throw new Error('репозиторий: ' + agg.errors[0].message + '; таблица: ' + agg.errors[1].message); }
  if (age(first) < 8 * 3600e3) return first;
  await Promise.race([Promise.allSettled(tasks), sleep(6000)]);
  return got.sort((a, b) => age(a) - age(b))[0];
}

export function sheetData(kind) {
  const m = memo[kind];
  if (m && Date.now() - m.t < 120000) return m.p;
  const p = bestCopy(kind);
  memo[kind] = { t: Date.now(), p };
  p.catch(() => { delete memo[kind]; });
  return p;
}
export const sheetStocks = () => sheetData('stocks');

export async function putData(kind, body) {
  const c = await cfg();
  if (!c) throw new Error('Google Таблица не подключена');
  const r = await tf(c.url, { method: 'POST', body: JSON.stringify({ a: 'dataput', k: kind, ...body }), redirect: 'follow' }, 120000);
  const j = await r.json();
  if (!j.ok) throw new Error({ auth: 'неверное имя или пароль облака', sanity: 'цены не прошли проверку', bad: 'неверные данные', rate: 'слишком часто: повторите через пару минут' }[j.err] || j.err || 'ошибка таблицы');
  delete memo[kind];
  return j;
}
export const putStocks = (b) => putData('stocks', b);
