import { getJson, net } from './net.js';
import { sheetFx, sheetData } from './cloudfx.js';
import { setSpecs } from '../engine/specs.js';
import { pageAll } from '../engine/paging.js';

const ISS = 'https://iss.moex.com/iss';
const IV = { '10m': 10, '1h': 60, '1d': 24, '1w': 7, '1M': 31 };
const DAYS = { '10m': 5, '1h': 30, '1d': 420, '1w': 1900, '1M': 3650 };
// Часовые свечи всегда берутся за 200 календарных дней постранично: ISS отдаёт не больше 500 строк за запрос, а 4h Мосбиржи строится из 1h и без этого не набирает 200 свечей для EMA 200 среднесрока и долгосрока.
// Результат по инструменту кэшируется на 4 минуты, чтобы три горизонта и проходы автоторговли не качали одно и то же. Строки с нулевой или неверной ценой отбрасываются: они дают нереальный ATR.
const DEEP_DAYS = 200;
const HCACHE = new Map(), HTTL = 4 * 60e3;
const sane = (a) => a.filter((c) => [c.o, c.h, c.l, c.c].every((x) => Number.isFinite(x) && x > 0) && c.h >= c.l);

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

// Режимы раздела анализа: stocks (акции), funds (фонды), metals (металлы). Кнопки добавляет boot.js, stocks() отдаёт список выбранного режима.
export const mode = { kind: 'stocks', funds: false };
export const setMode = (m) => { mode.kind = m === 'funds' || m === 'metals' ? m : 'stocks'; mode.funds = mode.kind === 'funds'; };
// Справочник бумаг, которые приложение уже видело: тикер -> { name, full, isin, ... }. Им пользуется карточка актива (названия и коды).
export const registry = new Map();
const reg = (list) => { list.forEach((x) => registry.set(x.id, x)); return list; };
const fundIds = new Set();
export const MM_RE = /(ликвидн|денежн|рынок денег|накопительн\S* в руб|money|краткосроч|ультракорот)/i;
export const METAL_RE = /(золот|серебр|платин|палладий|драгоценн)/i;
export const isMoneyMarket = (f) => MM_RE.test((f && f.name) || '');
const viaSheet = (d) => { usedSnapshot.on = true; usedSnapshot.sheet = true; usedSnapshot.updated = d.updated; };

// Правила торгов для расчёта позиции: размер лота (LOTSIZE, объём заявки кратен ему) и шаг цены (MINSTEP). Берутся только из живого ответа биржи.
export function specsFrom(list) {
  const m = {};
  for (const x of list || []) { const lot = +(x && x.lot), tick = +(x && x.tick); if (x && x.id && lot > 0 && tick > 0) m[x.id] = { lot, tick }; }
  return m;
}

// Спотовые драгметаллы на валютном рынке Мосбиржи: цена в рублях за грамм.
export const METALS = [
  { id: 'GLDRUB_TOM', name: 'Золото', full: 'Золото, ₽ за грамм (GLD/RUB_TOM)' },
  { id: 'SLVRUB_TOM', name: 'Серебро', full: 'Серебро, ₽ за грамм (SLV/RUB_TOM)' },
  { id: 'PLTRUB_TOM', name: 'Платина', full: 'Платина, ₽ за грамм (PLT/RUB_TOM)' },
  { id: 'PLDRUB_TOM', name: 'Палладий', full: 'Палладий, ₽ за грамм (PLD/RUB_TOM)' },
];
const METAL_BASE = 'currency/markets/selt/boards/CETS';
const isMetalId = (id) => METALS.some((m) => m.id === id);
export const kindOf = (id) => (isMetalId(id) ? 'metal' : fundIds.has(id) ? 'fund' : 'stock');

// С 22 июня 2026 паи торгуются на том же режиме TQBR, что и акции. Фонды отличает код вида инструмента INSTRID (начинается с IF).
// IFTF и IFAY это биржевые фонды (БПИФ, ETF); IFA1 это паи открытых, закрытых и интервальных фондов, у многих мал оборот, но среди них есть нужные (например ВИМ-Золото).
const isFundRow = (s) => /^IF/.test(s.INSTRID || '');
const isShareRow = (s) => !/^IF/.test(s.INSTRID || '');
async function tqbrRows() {
  const js = await get(`${ISS}/engines/stock/markets/shares/boards/TQBR/securities.json?iss.meta=off&iss.only=securities,marketdata&securities.columns=SECID,SHORTNAME,SECNAME,ISIN,INSTRID,LISTLEVEL,PREVPRICE,LOTSIZE,MINSTEP&marketdata.columns=SECID,LAST,VALTODAY,LASTCHANGEPRC`);
  const md = Object.fromEntries(table(js, 'marketdata').map((x) => [x.SECID, x]));
  return table(js, 'securities').map((s) => { const m = md[s.SECID] || {}; return { ...s, price: m.LAST || s.PREVPRICE, vol: m.VALTODAY || 0, chg: m.LASTCHANGEPRC ?? 0 }; });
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

export async function stocks(levels = [1, 2], opt = {}) {
  if (!opt.live && mode.kind === 'funds') return (await funds(opt)).filter((x) => !isMoneyMarket(x)).slice(0, 150);
  if (!opt.live && mode.kind === 'metals') return metals(opt);
  try {
    const out = (await tqbrRows()).filter((s) => isShareRow(s) && s.LISTLEVEL != null && levels.includes(s.LISTLEVEL))
      .map((s) => ({ id: s.SECID, name: s.SHORTNAME || s.SECID, full: s.SECNAME || '', isin: s.ISIN || '', board: 'TQBR', level: s.LISTLEVEL, price: s.price, vol: s.vol, chg24: s.chg, lot: s.LOTSIZE, tick: s.MINSTEP }))
      .sort((a, b) => b.vol - a.vol);
    if (out.length) { setSpecs('stock', specsFrom(out)); return reg(out); }
  } catch { /* fallbacks below */ }
  if (opt.live) throw new Error('Мосбиржа недоступна с этого устройства');
  const sn = await snapshot('stocks');
  if (sn && sn.list && sn.list.length) { usedSnapshot.on = true; return reg(sn.list.filter((s) => s.level == null || levels.includes(s.level))); }
  let shErr = null;
  try {
    const sh = await sheetData('stocks');
    viaSheet(sh);
    return reg(sh.list.filter((s) => s.level == null || levels.includes(s.level)));
  } catch (e) { shErr = e; }
  throw new Error('Мосбиржа не открывается с этой сети, а сохранённой копии нет. Копия: ' + (shErr ? shErr.message : 'пуста') + '. Если при открытии iss.moex.com в браузере появляется предупреждение о сертификате, установите сертификаты Минцифры; либо включите VPN.');
}

export async function funds(opt = {}) {
  let res = [];
  try {
    res = (await tqbrRows()).filter(isFundRow)
      .map((s) => ({ id: s.SECID, name: (s.SECNAME || s.SHORTNAME || s.SECID).slice(0, 60), short: s.SHORTNAME || '', full: s.SECNAME || '', isin: s.ISIN || (/^RU/.test(s.SECID) ? s.SECID : ''), board: 'TQBR', level: null, price: s.price, vol: s.vol, chg24: s.chg, low: s.INSTRID === 'IFA1', lot: s.LOTSIZE, tick: s.MINSTEP }))
      .filter((x) => x.price > 0).sort((a, b) => b.vol - a.vol);
  } catch { /* копия ниже */ }
  if (res.length) { res.forEach((x) => fundIds.add(x.id)); setSpecs('fund', specsFrom(res)); return reg(res); }
  if (opt.live) throw new Error('Мосбиржа недоступна с этого устройства');
  try {
    const sh = await sheetData('funds');
    viaSheet(sh);
    sh.list.forEach((x) => fundIds.add(x.id));
    return reg(sh.list);
  } catch (e) {
    throw new Error('Фонды: Мосбиржа не открывается с этой сети. Копия: ' + e.message);
  }
}

// Металлы: четыре спотовых инструмента и фонды на драгметаллы (золото, серебро и т. д.).
export async function metals(opt = {}) {
  const out = [];
  await Promise.all(METALS.map(async (m) => {
    try {
      const c = await rows(METAL_BASE, m.id, '1d');
      if (c.length > 2) { const l = c.at(-1), p = c.at(-2); out.push({ ...m, board: 'CETS', level: null, price: l.c, vol: 0, chg24: (l.c / p.c - 1) * 100 }); }
    } catch { /* инструмент не ответил */ }
  }));
  let list = METALS.map((m) => out.find((x) => x.id === m.id)).filter(Boolean);
  if (!list.length) {
    if (opt.live) throw new Error('Мосбиржа недоступна с этого устройства');
    try { const sh = await sheetData('metals'); viaSheet(sh); list = sh.list.filter((x) => isMetalId(x.id)); } catch { /* копии нет */ }
  }
  let fl = [];
  try { fl = (await funds(opt)).filter((f) => METAL_RE.test(f.name)); } catch { /* без фондов */ }
  const all = [...list, ...fl];
  if (!all.length) throw new Error('Металлы: Мосбиржа не открывается с этой сети, а копии нет');
  return reg(all);
}

async function rows(base, id, tf, o) {
  const deep = tf === '1h', ck = base + '|' + id;
  if (deep) { const h = HCACHE.get(ck); if (h && Date.now() - h.at < HTTL) return h.rows.slice(); }
  const from = new Date(Date.now() - (deep ? DEEP_DAYS : DAYS[tf]) * 864e5).toISOString().slice(0, 10);
  const page = async (start) => table(await get(`${ISS}/engines/${base}/securities/${id}/candles.json?iss.meta=off&interval=${IV[tf]}&from=${from}${start ? '&start=' + start : ''}`, o), 'candles').map((r) => ({ t: ts(r.begin), o: r.open, h: r.high, l: r.low, c: r.close, v: r.volume }));
  // Первая страница обязательна; если одна из следующих не загрузилась, остаются уже полученные свечи.
  const out = sane(deep ? await pageAll((s) => (s ? page(s).catch(() => []) : page(s)), { pause: () => sleep(120) }) : await page(0));
  if (deep && out.length) HCACHE.set(ck, { at: Date.now(), rows: out });
  return out;
}

export async function candles(id, tf, kind = 'shares/boards/TQBR', opt = {}) {
  const base = isMetalId(id) ? METAL_BASE : kind === 'index' ? 'index/boards/SNDX' : kind;
  const full = isMetalId(id) ? base : 'stock/markets/' + base;
  try {
    return await rows(full, id, tf);
  } catch (e) {
    if (opt.live) throw e;
    const order = isMetalId(id) ? ['metals'] : fundIds.has(id) || mode.kind === 'funds' ? ['funds', 'stocks'] : ['stocks', 'funds'];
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

const CETS = 'currency/markets/selt/boards/CETS';
const FX = {
  USD: [['USDRUBF', 'futures/markets/forts'], ['USDRUB_TOM', 'currency/markets/selt/boards/CETS']],
  EUR: [['EURRUBF', 'futures/markets/forts'], ['EURRUB_TOM', 'currency/markets/selt/boards/CETS']],
  CNY: [['CNYRUBF', 'futures/markets/forts'], ['CNYRUB_TOM', 'currency/markets/selt/boards/CETS']],
  // Другие пары к рублю из раздела «Валюта» БКС: только валютный рынок Мосбиржи (фьючерсов нет). Если инструмента нет на бирже, пара покажется как «без данных».
  ...Object.fromEntries(['AED', 'KZT', 'KGS', 'AMD', 'BYN', 'TRY'].map((c) => [c, [[c + 'RUB_TOM', CETS]]])),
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
    const w = await Promise.race([settle, sleep(8000).then(() => ({ e: new Error('не ответила за 8 с дополнительно') })) ]);
    if (w.r) return w.r;
  }
  const last = loadLast(code);
  if (last) { usedSnapshot.on = true; return last; }
  throw new Error(`Мосбиржа: ${first.e ? first.e.message : 'не ответила'}. ${cm}`);
}
