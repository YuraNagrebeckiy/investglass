import { getJson, net } from './net.js';
import { sheetFx, sheetData } from './cloudfx.js';

const ISS = 'https://iss.moex.com/iss';
const IV = { '10m': 10, '1h': 60, '1d': 24, '1w': 7, '1M': 31 };
const DAYS = { '10m': 5, '1h': 30, '1d': 420, '1w': 1900, '1M': 3650 };

const table = (js, t) => (js[t] ? js[t].data.map((r) => Object.fromEntries(js[t].columns.map((c, i) => [c, r[i]]))) : []);
const get = (u, o) => getJson(u, { validate: (j) => j && typeof j === 'object', ...o });
const ts = (s) => Math.floor(Date.parse(s.replace(' ', 'T') + '+03:00') / 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const snaps = {};
const snapshot = async (name) => {
  if (snaps[name] === undefined) snaps[name] = await fetch(`data/${name}.json`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return snaps[name];
};
const unpack = (a) => a.map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }));
export const usedSnapshot = { on: false, sheet: false, updated: '' };
export { net };

// Режимы раздела анализа: stocks (акции), funds (фонды), metals (драгоценные металлы). Кнопки в разделе переключают режим, а stocks() отдаёт нужный список.
export const mode = { funds: false, metals: false };
export const setMode = (m) => { mode.funds = m === 'funds'; mode.metals = m === 'metals'; };
const fundIds = new Set();
export const MM_RE = /(ликвидн|денежн|рынок денег|накопительн\S* в руб|money|краткосроч|ультракорот)/i;
export const METAL_RE = /(золот|серебр|платин|паллад|драгмет|драгоцен|\bgold\b|\bsilver\b)/i;
export const isMoneyMarket = (f) => MM_RE.test((f && f.name) || '');
const viaSheet = (d) => { usedSnapshot.on = true; usedSnapshot.sheet = true; usedSnapshot.updated = d.updated; };

// Драгоценные металлы на валютном рынке Мосбиржи: спот с расчётами «завтра» за рубли, цена за 1 грамм.
export const METALS = [
  { id: 'GLDRUB_TOM', name: 'Золото', full: 'GLD/РУБ_TOM, золото за рубли', gram: true },
  { id: 'SLVRUB_TOM', name: 'Серебро', full: 'SLV/РУБ_TOM, серебро за рубли', gram: true },
  { id: 'PLTRUB_TOM', name: 'Платина', full: 'PLT/РУБ_TOM, платина за рубли', gram: true },
  { id: 'PLDRUB_TOM', name: 'Палладий', full: 'PLD/РУБ_TOM, палладий за рубли', gram: true },
];
const METAL_BASE = 'currency/markets/selt/boards/CETS';
const metalOf = (id) => METALS.find((m) => m.id === id);

// С 22 июня 2026 паи торгуются на том же режиме TQBR, что и акции. Фонды отличает код вида инструмента INSTRID (начинается с IF):
// IFTF и IFAY это биржевые фонды (БПИФ, ETF), IFA1 это паи открытых, закрытых и интервальных фондов, у многих малый оборот.
const isFundRow = (s) => /^IF/.test(s.INSTRID || '');
const isShareRow = (s) => !/^IF/.test(s.INSTRID || '');
const COLS = 'securities.columns=SECID,SHORTNAME,SECNAME,INSTRID,LISTLEVEL,PREVPRICE,ISIN&marketdata.columns=SECID,LAST,VALTODAY,LASTCHANGEPRC';
const rowOf = (s, m, board) => ({ ...s, board, price: (m && m.LAST) || s.PREVPRICE, vol: (m && m.VALTODAY) || 0, chg: (m && m.LASTCHANGEPRC) ?? 0 });
const info0 = {};
let tqbrCache = null;
async function tqbrRows() {
  if (tqbrCache && Date.now() - tqbrCache.t < 180000) return tqbrCache.rows;
  const js = await get(`${ISS}/engines/stock/markets/shares/boards/TQBR/securities.json?iss.meta=off&iss.only=securities,marketdata&${COLS}`);
  const md = Object.fromEntries(table(js, 'marketdata').map((x) => [x.SECID, x]));
  const rows = table(js, 'securities').map((s) => rowOf(s, md[s.SECID], 'TQBR'));
  rows.forEach((r) => { info0[r.SECID] = r; });
  tqbrCache = { t: Date.now(), rows };
  return rows;
}
const stockItem = (s) => ({ id: s.SECID, name: s.SHORTNAME || s.SECID, short: s.SHORTNAME, full: s.SECNAME, isin: s.ISIN, board: s.board, level: s.LISTLEVEL, price: s.price, vol: s.vol, chg24: s.chg });
const fundItem = (s) => ({ id: s.SECID, name: (s.SECNAME || s.SHORTNAME || s.SECID).slice(0, 60), short: s.SHORTNAME, full: s.SECNAME, isin: s.ISIN, board: s.board, level: null, small: s.INSTRID === 'IFA1', price: s.price, vol: s.vol, chg24: s.chg });

// ---------- Свои бумаги: найти на бирже и добавить в анализ ----------
const EXTRA_KEY = 'ig_extra';
export const getExtras = () => { try { return JSON.parse(localStorage.getItem(EXTRA_KEY)) || []; } catch { return []; } };
export function addExtra(id, board = 'TQBR') {
  const a = getExtras().filter((x) => x.id !== id);
  a.push({ id, board });
  localStorage.setItem(EXTRA_KEY, JSON.stringify(a.slice(-60)));
}
export function removeExtra(id) { localStorage.setItem(EXTRA_KEY, JSON.stringify(getExtras().filter((x) => x.id !== id))); }
export async function searchSec(q) {
  const js = await get(`${ISS}/securities.json?q=${encodeURIComponent(q)}&iss.meta=off&iss.only=securities&securities.columns=secid,shortname,name,isin,group,primary_boardid,is_traded&limit=20`);
  return table(js, 'securities').filter((x) => x.is_traded === 1 && /^stock_(shares|ppif|etf|dr)/.test(x.group || '')).map((x) => ({ id: x.secid, short: x.shortname, full: x.name, isin: x.isin, board: x.primary_boardid || 'TQBR', fund: /ppif|etf/.test(x.group) }));
}
async function extraRows() {
  const out = [];
  for (const e of getExtras()) {
    try {
      const js = await get(`${ISS}/engines/stock/markets/shares/boards/${e.board}/securities/${encodeURIComponent(e.id)}.json?iss.meta=off&iss.only=securities,marketdata&${COLS}`);
      const s = table(js, 'securities')[0], m = table(js, 'marketdata')[0];
      if (s) { const r = rowOf(s, m, e.board); info0[r.SECID] = r; out.push(r); }
    } catch { /* бумага недоступна, пропускаем */ }
  }
  return out;
}
const mergeUniq = (a, b) => { const ids = new Set(a.map((x) => x.id)); return a.concat(b.filter((x) => !ids.has(x.id))); };

// Справка об одной бумаге для карточки: короткое и полное название, код, ISIN.
export async function info(id) {
  if (metalOf(id)) { const m = metalOf(id); return { id, short: m.name, full: m.full, isin: '', board: 'CETS', kind: 'metal' }; }
  let r = info0[id];
  if (!r) { try { await tqbrRows(); r = info0[id]; } catch { /* нет связи */ } }
  if (!r) { try { await extraRows(); r = info0[id]; } catch { /* нет связи */ } }
  if (!r) return null;
  return { id, short: r.SHORTNAME, full: r.SECNAME, isin: r.ISIN, board: r.board, kind: isFundRow(r) ? 'fund' : 'stock', instr: r.INSTRID, level: r.LISTLEVEL };
}

// Недельные свечи из дневных (неделя с понедельника по московскому времени).
export function weekly(d) {
  const out = [];
  let key = null, cur = null;
  for (const r of d) {
    const k = Math.floor((Math.floor((r[0] + 10800) / 86400) + 3) / 7);
    if (k !== key) { cur = [r[0], r[1], r[2], r[3], r[4], r[5]]; out.push(cur); key = k; } else { cur[2] = Math.max(cur[2], r[2]); cur[3] = Math.min(cur[3], r[3]); cur[4] = r[4]; cur[5] += r[5]; }
  }
  return out;
}

async function metalsList(opt) {
  let spot = [];
  try {
    const js = await get(`${ISS}/engines/${METAL_BASE}/securities.json?iss.meta=off&iss.only=securities,marketdata&securities.columns=SECID,SHORTNAME,PREVPRICE&marketdata.columns=SECID,LAST,VALTODAY,LASTCHANGEPRC`);
    const md = Object.fromEntries(table(js, 'marketdata').map((x) => [x.SECID, x]));
    spot = table(js, 'securities').filter((s) => metalOf(s.SECID)).map((s) => { const m = md[s.SECID] || {}, d = metalOf(s.SECID); return { id: s.SECID, name: d.name + ' (₽ за грамм)', short: d.name, full: d.full, board: 'CETS', level: null, price: m.LAST || s.PREVPRICE, vol: m.VALTODAY || 0, chg24: m.LASTCHANGEPRC ?? 0 }; });
  } catch { /* спот недоступен */ }
  let fl = [];
  try { fl = (await funds(opt)).filter((x) => METAL_RE.test(x.name + ' ' + (x.full || ''))); } catch { /* фонды недоступны */ }
  const out = spot.concat(fl);
  if (!out.length) throw new Error('Металлы: Мосбиржа не открывается с этой сети.');
  return out;
}

async function fundsAsStocks(opt) {
  return (await funds(opt)).filter((x) => !isMoneyMarket(x)).slice(0, 150);
}

export async function stocks(levels = [1, 2], opt = {}) {
  if (!opt.live && mode.metals) return metalsList(opt);
  if (!opt.live && mode.funds) return fundsAsStocks(opt);
  try {
    const base = (await tqbrRows()).filter((s) => isShareRow(s) && s.LISTLEVEL != null && levels.includes(s.LISTLEVEL)).map(stockItem);
    const out = (opt.live ? base : mergeUniq(base, (await extraRows()).filter(isShareRow).map(stockItem))).sort((a, b) => b.vol - a.vol);
    if (out.length) return out;
  } catch { /* fallbacks below */ }
  if (opt.live) throw new Error('Мосбиржа недоступна с этого устройства');
  const sn = await snapshot('stocks');
  if (sn && sn.list && sn.list.length) { usedSnapshot.on = true; return sn.list.filter((s) => s.level == null || levels.includes(s.level)); }
  let shErr = null;
  try {
    const sh = await sheetData('stocks');
    viaSheet(sh);
    return sh.list.filter((s) => s.level == null || levels.includes(s.level));
  } catch (e) { shErr = e; }
  throw new Error('Мосбиржа не открывается с этой сети, а сохранённой копии нет. Копия: ' + (shErr ? shErr.message : 'пуста') + '. Если при открытии iss.moex.com в браузере появляется предупреждение о сертификате, установите сертификаты Минцифры; либо включите VPN.');
}

export async function funds(opt = {}) {
  let res = [];
  try {
    const base = (await tqbrRows()).filter(isFundRow).map(fundItem).filter((x) => x.price > 0);
    const more = opt.live ? [] : (await extraRows()).filter(isFundRow).map(fundItem).filter((x) => x.price > 0);
    res = mergeUniq(base, more).sort((a, b) => b.vol - a.vol);
  } catch { /* копия ниже */ }
  if (res.length) { res.forEach((x) => fundIds.add(x.id)); return res; }
  if (opt.live) throw new Error('Мосбиржа недоступна с этого устройства');
  try {
    const sh = await sheetData('funds');
    viaSheet(sh);
    sh.list.forEach((x) => fundIds.add(x.id));
    return sh.list;
  } catch (e) {
    throw new Error('Фонды: Мосбиржа не открывается с этой сети. Копия: ' + e.message);
  }
}

async function rows(base, id, tf, o) {
  const from = new Date(Date.now() - DAYS[tf] * 864e5).toISOString().slice(0, 10);
  const js = await get(`${ISS}/engines/${base}/securities/${id}/candles.json?iss.meta=off&interval=${IV[tf]}&from=${from}`, o);
  return table(js, 'candles').map((r) => ({ t: ts(r.begin), o: r.open, h: r.high, l: r.low, c: r.close, v: r.volume }));
}

export async function candles(id, tf, kind = 'shares/boards/TQBR', opt = {}) {
  let path;
  if (metalOf(id)) path = METAL_BASE;
  else if (kind === 'index') path = 'stock/markets/index/boards/SNDX';
  else { const b = info0[id] && info0[id].board; path = 'stock/markets/' + (kind === 'shares/boards/TQBR' && b && b !== 'TQBR' ? 'shares/boards/' + b : kind); }
  try {
    return await rows(path, id, tf);
  } catch (e) {
    if (opt.live) throw e;
    const order = fundIds.has(id) || mode.funds ? ['funds', 'stocks'] : ['stocks', 'funds'];
    if (order[0] === 'stocks' && tf === '1d') {
      const sn = await snapshot('stocks');
      const a = sn && sn.candles && sn.candles[id];
      if (a && a.length) { usedSnapshot.on = true; return unpack(a); }
    }
    for (const skey of order) {
      try {
        const sh = await sheetData(skey);
        let a = sh.candles[id + '|' + tf];
        if (!a && tf === '1w') { const d = sh.candles[id + '|1d']; if (d) a = weekly(d); }
        if (a && a.length) { viaSheet(sh); return unpack(a); }
      } catch { /* нет копии */ }
    }
    throw e;
  }
}

export const benchmark = (tf = '1d') => candles('IMOEX', tf, 'index');

const FX = {
  USD: [['USDRUBF', 'futures/markets/forts'], ['USDRUB_TOM', 'currency/markets/selt/boards/CETS']],
  EUR: [['EURRUBF', 'futures/markets/forts'], ['EURRUB_TOM', 'currency/markets/selt/boards/CETS']],
  CNY: [['CNYRUBF', 'futures/markets/forts'], ['CNYRUB_TOM', 'currency/markets/selt/boards/CETS']],
};

const CBR = 'https://www.cbr-xml-daily.ru';
const ROUTES = [
  (u) => u,
  (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  (u) => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u),
];
async function tfetch(u, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await fetch(u, { signal: c.signal }); } finally { clearTimeout(t); }
}
const readCbrCache = () => { try { const c = JSON.parse(localStorage.getItem('cbr_fx_v1')); if (c && Date.now() - c.t < 6 * 3600e3 && c.USD && c.USD.length >= 60) return c; } catch { /* none */ } return null; };

async function cbrLoad() {
  let route = null, first = null;
  for (const rt of ROUTES) {
    try { const r = await tfetch(rt(`${CBR}/daily_json.js`), 4000); if (r.ok) { first = await r.json(); route = rt; break; } } catch { /* next route */ }
  }
  if (!route) throw new Error('курсы ЦБ недоступны с вашего подключения');
  const out = { USD: new Map(), EUR: new Map(), CNY: new Map() };
  const add = (j) => { const t = Math.floor(Date.parse(j.Date) / 1000); for (const k of Object.keys(out)) { const v = j.Valute && j.Valute[k]; if (v) out[k].set(t, v.Value / v.Nominal); } };
  add(first);
  const urls = [], d = new Date();
  for (let i = 0; i < 230 && urls.length < 160; i++) {
    const x = new Date(d.getTime() - i * 864e5);
    if (x.getUTCDay() === 0 || x.getUTCDay() === 6) continue;
    urls.push(`${CBR}/archive/${x.getUTCFullYear()}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${String(x.getUTCDate()).padStart(2, '0')}/daily_json.js`);
  }
  const snap = () => { const res = { t: Date.now() }; for (const k of Object.keys(out)) res[k] = [...out[k].entries()].sort((a, b) => a[0] - b[0]); return res; };
  return new Promise((resolve, reject) => {
    let i = 0, resolved = false;
    const early = () => { if (!resolved && out.USD.size >= 70) { resolved = true; resolve(snap()); } };
    const worker = async () => {
      while (i < urls.length) {
        const u = urls[i++];
        try { const r = await tfetch(route(u), 4500); if (r.ok) add(await r.json()); } catch { /* skip day */ }
        early();
      }
    };
    Promise.all(Array.from({ length: route === ROUTES[0] ? 12 : 5 }, worker)).then(() => {
      const res = snap();
      if (res.USD.length >= 60) { try { localStorage.setItem('cbr_fx_v1', JSON.stringify(res)); } catch { /* quota */ } }
      if (!resolved) { resolved = true; if (res.USD.length >= 60) resolve(res); else reject(new Error('курсы ЦБ недоступны')); }
    });
  });
}
let cbrP = null;
function cbrSeries() {
  const c = readCbrCache();
  if (c) return Promise.resolve(c);
  if (!cbrP) cbrP = cbrLoad().finally(() => setTimeout(() => { cbrP = null; }, 20000));
  return cbrP;
}

const fxCache = {};
const saveLast = (code, r) => { try { localStorage.setItem('fxlast_' + code, JSON.stringify({ t: Date.now(), source: r.source, c: r.candles.slice(-300).map((x) => [x.t, x.o, x.h, x.l, x.c, x.v]) })); } catch { /* quota */ } };
const loadLast = (code) => {
  try {
    const o = JSON.parse(localStorage.getItem('fxlast_' + code));
    if (o && o.c && o.c.length > 60) return { candles: unpack(o.c), source: 'последние данные, сохранённые на этом устройстве ' + new Date(o.t).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) + ' (' + o.source + ')' };
  } catch { /* none */ }
  return null;
};

export async function fx(code, tf = '1d') {
  const day = tf === '1d', hit = fxCache[code];
  if (day && hit && Date.now() - hit.t < 45000) return hit.r;
  const moexP = (async () => {
    let err = null;
    for (const [id, base] of FX[code]) {
      try {
        const c = await rows(base, id, tf, day ? { timeout: 4500, proxyMs: 6000 } : undefined);
        if (c.length > 30) { const r = { candles: c, source: id + (net.via !== 'напрямую' ? ', ' + net.via : '') }; if (day) { fxCache[code] = { t: Date.now(), r }; saveLast(code, r); } return r; }
      } catch (e) { err = e; }
    }
    throw err || new Error('нет данных ' + code);
  })();
  if (!day) return moexP;
  moexP.catch(() => {});
  const settle = moexP.then((r) => ({ r }), (e) => ({ e }));
  const first = await Promise.race([settle, sleep(3000).then(() => ({ late: true }))]);
  if (first.r) return first.r;
  const sn = await snapshot('fx');
  if (sn && sn[code] && sn[code].candles.length > 30) {
    usedSnapshot.on = true;
    return { candles: unpack(sn[code].candles), source: sn[code].source + ', снимок от ' + new Date(sn.updated).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) };
  }
  const viaCbr = (async () => {
    const s = await cbrSeries(), a = s[code];
    if (a && a.length > 60) return { candles: a.map(([t, v]) => ({ t, o: v, h: v, l: v, c: v, v: 0 })), source: 'официальный курс ЦБ РФ, только закрытие за ' + a.length + ' дн. (Мосбиржа не ответила)' };
    throw new Error('мало данных');
  })();
  const viaShFx = sheetFx(code);
  viaCbr.catch(() => {}); viaShFx.catch(() => {});
  let res = await Promise.race([viaCbr.catch(() => null), sleep(2500).then(() => null)]), cbrErr = null, shErr = null;
  if (!res) { try { res = await viaShFx; } catch (e) { shErr = e; } }
  if (!res) { const l0 = loadLast(code); if (l0) { usedSnapshot.on = true; return l0; } }
  if (!res) { try { res = await viaCbr; } catch (e) { cbrErr = e; } }
  if (res) { usedSnapshot.on = true; saveLast(code, res); return res; }
  const cm = `ЦБ: ${cbrErr ? cbrErr.message : 'нет ответа'}. Google Таблица: ${shErr ? shErr.message : 'нет ответа'}`;
  if (first.late) {
    const w = await Promise.race([settle, sleep(8000).then(() => ({ e: new Error('не ответила за 8 с дополнительно') }))]);
    if (w.r) return w.r;
  }
  const last = loadLast(code);
  if (last) { usedSnapshot.on = true; return last; }
  throw new Error(`Мосбиржа: ${first.e ? first.e.message : 'не ответила'}. ${cm}`);
}
