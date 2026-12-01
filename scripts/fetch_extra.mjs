// Дополнение к fetch_market.mjs: копия фондов вместе с паями (IFA1), ISIN и закреплёнными фондами, а также копия драгметаллов.
// Запускается после fetch_market.mjs и перезаписывает data/market-funds.json, создаёт data/market-metals.json.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const ISS = 'https://iss.moex.com/iss';
const PIN = ['RU000A101NZ2'];
const MM_RE = /(ликвидн|денежн|рынок денег|накопительн\S* в руб|money|краткосроч|ультракорот)/i;
const METALS = [['GLDRUB_TOM', 'Золото', 'Золото, ₽ за грамм (GLD/RUB_TOM)'], ['SLVRUB_TOM', 'Серебро', 'Серебро, ₽ за грамм (SLV/RUB_TOM)'], ['PLTRUB_TOM', 'Платина', 'Платина, ₽ за грамм (PLT/RUB_TOM)'], ['PLDRUB_TOM', 'Палладий', 'Палладий, ₽ за грамм (PLD/RUB_TOM)']];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => { log.push(s); console.log(s); };

async function j(u, tries = 3) {
  let last;
  for (let k = 0; k < tries; k++) {
    try {
      const r = await fetch(u, { headers: { 'user-agent': 'investglass/0.4' }, signal: AbortSignal.timeout(20000) });
      if (r.ok) return await r.json();
      last = new Error(r.status + ' ' + u.split('?')[0]);
    } catch (e) { last = new Error(e.message + (e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '') + ' ' + u.split('?')[0]); }
    await sleep(1200 * (k + 1));
  }
  throw last;
}
async function pool(items, n, gap, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); if (gap) await sleep(gap); } }));
}
const tbl = (js, t) => (js[t] ? js[t].data.map((r) => Object.fromEntries(js[t].columns.map((c, i) => [c, r[i]]))) : []);
const r8 = (x) => +Number(x).toPrecision(8);
const pack = (rows) => rows.map(([t, o, h, l, c, v]) => [t, r8(o), r8(h), r8(l), r8(c), Math.round(+v || 0)]);
const ts = (s) => Math.floor(Date.parse(s.replace(' ', 'T') + '+03:00') / 1000);
const cand = async (base, id, interval, days) => {
  const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const js = await j(`${ISS}/engines/${base}/securities/${id}/candles.json?iss.meta=off&interval=${interval}&from=${from}`);
  return tbl(js, 'candles').map((r) => [ts(r.begin), r.open, r.high, r.low, r.close, r.volume]);
};

async function build(kind, list, jobs, load, min) {
  const candles = {}, errs = [];
  await pool(jobs, 4, 120, async ([id, tf, n]) => {
    try {
      const c = await load(id, tf, n);
      if (c.length > 10) candles[id + '|' + tf] = pack(c.slice(-n)); else errs.push(`${id}|${tf}: свечей ${c.length}`);
    } catch (e) { errs.push(`${id}|${tf}: ${e.message}`); }
  });
  const ok = list.filter((s) => candles[s.id + '|1d']);
  if (ok.length < min) throw new Error(`получено слишком мало: ${ok.length} из ${list.length}` + (errs.length ? '; ошибки: ' + errs.slice(0, 3).join(' | ') : ''));
  const keep = new Set(ok.map((s) => s.id)), out = {};
  for (const [k, v] of Object.entries(candles)) if (keep.has(k.split('|')[0])) out[k] = v;
  await mkdir('data', { recursive: true });
  await writeFile(`data/market-${kind}.json`, JSON.stringify({ ok: true, kind, updated: new Date().toISOString(), list: ok, candles: out }));
  return `${ok.length} бумаг, ${Object.keys(out).length} рядов`;
}

async function fundsStep() {
  const js = await j(`${ISS}/engines/stock/markets/shares/boards/TQBR/securities.json?iss.meta=off&iss.only=securities,marketdata&securities.columns=SECID,SHORTNAME,SECNAME,ISIN,INSTRID,PREVPRICE&marketdata.columns=SECID,LAST,VALTODAY,LASTCHANGEPRC`);
  const md = Object.fromEntries(tbl(js, 'marketdata').map((x) => [x.SECID, x]));
  const all = tbl(js, 'securities').filter((s) => /^IF/.test(s.INSTRID || '')).map((s) => {
    const m = md[s.SECID] || {};
    return { id: s.SECID, name: (s.SECNAME || s.SHORTNAME || s.SECID).slice(0, 60), short: s.SHORTNAME || '', full: s.SECNAME || '', isin: s.ISIN || (/^RU/.test(s.SECID) ? s.SECID : ''), board: 'TQBR', level: null, price: m.LAST || s.PREVPRICE, vol: m.VALTODAY || 0, chg24: m.LASTCHANGEPRC ?? 0, low: s.INSTRID === 'IFA1' };
  }).filter((x) => x.price > 0).sort((a, b) => b.vol - a.vol);
  const list = all.filter((x) => !MM_RE.test(x.name)).slice(0, 40);
  for (const id of PIN) { const p = all.find((x) => x.id === id); if (p && !list.some((x) => x.id === id)) list.push(p); else if (!p) note('funds: закреплённый фонд ' + id + ' не найден среди ' + all.length + ' фондов'); }
  note(`funds: всего ${all.length}, в копию ${list.length}, из них паев с малым оборотом ${list.filter((x) => x.low).length}`);
  const jobs = [...list.map((x) => [x.id, '1d', 260]), ...list.slice(0, 10).map((x) => [x.id, '1h', 200])];
  return await build('funds', list, jobs, (id, tf, n) => cand('stock/markets/shares/boards/TQBR', id, tf === '1h' ? 60 : 24, tf === '1h' ? 30 : 420).then((c) => c.slice(-n)), 8);
}

async function metalsStep() {
  const base = 'currency/markets/selt/boards/CETS', list = [];
  const closes = {};
  await Promise.all(METALS.map(async ([id, name, full]) => {
    try {
      const c = await cand(base, id, 24, 30);
      if (c.length > 2) { const l = c.at(-1)[4], p = c.at(-2)[4]; closes[id] = [l, p]; }
    } catch (e) { note('metals ' + id + ': ' + e.message); }
  }));
  for (const [id, name, full] of METALS) if (closes[id]) list.push({ id, name, full, board: 'CETS', level: null, price: closes[id][0], vol: 0, chg24: (closes[id][0] / closes[id][1] - 1) * 100 });
  const jobs = [...list.map((x) => [x.id, '1d', 260]), ...list.map((x) => [x.id, '1h', 200])];
  return await build('metals', list, jobs, (id, tf, n) => cand(base, id, tf === '1h' ? 60 : 24, tf === '1h' ? 30 : 420).then((c) => c.slice(-n)), 3);
}

for (const [name, fn] of [['funds', fundsStep], ['metals', metalsStep]]) {
  try { note('ok ' + name + ' ' + (await fn())); } catch (e) { note('FAIL ' + name + ': ' + e.message); }
}
try {
  const st = JSON.parse(await readFile('data/market-status.json', 'utf8'));
  st.log = (st.log || []).filter((x) => !/funds/.test(x)).concat(log);
  await writeFile('data/market-status.json', JSON.stringify(st, null, 1));
} catch { await writeFile('data/market-status.json', JSON.stringify({ updated: new Date().toISOString(), log }, null, 1)); }
