// Копии рынков для устройств, которым закрыты биржи: запускается заданием GitHub (см. .github/workflows/update-data.yml)
// и пишет файлы data/market-crypto.json, data/market-stocks.json, data/market-funds.json. Приложение читает их с того же адреса, где лежит само.
import { writeFile, mkdir } from 'node:fs/promises';

const ISS = 'https://iss.moex.com/iss';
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

async function build(kind, list, jobs, load, gap) {
  const candles = {}, errs = [];
  await pool(jobs, 4, gap, async ([id, tf, n]) => {
    try {
      const c = await load(id, tf, n);
      if (c.length > 10) candles[id + '|' + tf] = pack(c.slice(-n)); else errs.push(`${id}|${tf}: свечей ${c.length}`);
    } catch (e) { errs.push(`${id}|${tf}: ${e.message}`); }
  });
  const ok = list.filter((s) => candles[s.id + '|1d'] || candles[s.id + '|4h']);
  if (ok.length < 8) throw new Error(`получено слишком мало бумаг: ${ok.length} из ${list.length}` + (errs.length ? '; ошибки: ' + errs.slice(0, 3).join(' | ') : ''));
  const keep = new Set(ok.map((s) => s.id)), out = {};
  for (const [k, v] of Object.entries(candles)) if (keep.has(k.split('|')[0]) || k.startsWith('IMOEX|')) out[k] = v;
  await mkdir('data', { recursive: true });
  await writeFile(`data/market-${kind}.json`, JSON.stringify({ ok: true, kind, updated: new Date().toISOString(), list: ok, candles: out }));
  return `${ok.length} бумаг, ${Object.keys(out).length} рядов`;
}

// ---------- Крипта: OKX, а если закрыт, Binance ----------
const STABLE = /^(USDC|DAI|TUSD|FDUSD|USDE|USD1|PYUSD|USDG|EURC|USDT)-/;
const BSTABLE = /^(USDC|FDUSD|TUSD|USDP|DAI|EUR|AEUR|USDE|USD1|PYUSD|BUSD|XUSD)$/;
async function cryptoOkx() {
  let base = null, tick = null;
  for (const h of ['https://www.okx.com/api/v5', 'https://openapi.okx.com/api/v5']) {
    try { const t = await j(h + '/market/tickers?instType=SPOT'); if (t.code === '0') { base = h; tick = t.data; break; } } catch (e) { note('okx ' + e.message); }
  }
  if (!tick) throw new Error('OKX недоступен');
  const list = tick.filter((x) => x.instId.endsWith('-USDT') && !STABLE.test(x.instId))
    .map((x) => ({ id: x.instId, name: x.instId.replace('-USDT', ''), price: +x.last, vol: +x.volCcy24h, chg24: (+x.last / +x.open24h - 1) * 100 }))
    .sort((a, b) => b.vol - a.vol).slice(0, 25);
  const bar = { '1d': '1D', '4h': '4H', '1h': '1H' };
  const load = async (id, tf, n) => {
    const r = await j(`${base}/market/candles?instId=${id}&bar=${bar[tf]}&limit=${n}`);
    if (r.code !== '0') throw new Error(r.msg);
    return r.data.reverse().map((x) => [Math.floor(+x[0] / 1000), +x[1], +x[2], +x[3], +x[4], +x[5]]);
  };
  return { list, load, src: 'okx' };
}
async function cryptoBinance() {
  const B = 'https://data-api.binance.vision/api/v3';
  const rows = await j(B + '/ticker/24hr');
  const list = rows.filter((x) => x.symbol.endsWith('USDT') && x.symbol.length > 4 && !BSTABLE.test(x.symbol.slice(0, -4)))
    .map((x) => ({ id: x.symbol.slice(0, -4) + '-USDT', name: x.symbol.slice(0, -4), price: +x.lastPrice, vol: +x.quoteVolume, chg24: +x.priceChangePercent }))
    .filter((x) => x.price > 0 && x.vol > 0).sort((a, b) => b.vol - a.vol).slice(0, 25);
  const load = async (id, tf, n) => (await j(`${B}/klines?symbol=${id.replace('-', '')}&interval=${tf}&limit=${n}`)).map((x) => [Math.floor(+x[0] / 1000), +x[1], +x[2], +x[3], +x[4], +x[5]]);
  return { list, load, src: 'binance' };
}
async function cryptoStep() {
  let s;
  try { s = await cryptoOkx(); } catch (e) { note('crypto okx: ' + e.message); s = await cryptoBinance(); }
  const jobs = [...s.list.map((x) => [x.id, '1d', 220]), ...s.list.map((x) => [x.id, '4h', 220]), ...s.list.slice(0, 8).map((x) => [x.id, '1h', 200])];
  return s.src + ': ' + (await build('crypto', s.list, jobs, s.load, 150));
}

// ---------- Мосбиржа: акции и фонды ----------
// С 22 июня 2026 паи торгуются на том же режиме TQBR, что и акции. Фонды отличает код вида инструмента INSTRID, он начинается с IF:
// IFTF и IFAY это биржевые фонды (БПИФ, ETF), IFA1 это паи закрытых и интервальных фондов с малым оборотом, их не берём.
const ts = (s) => Math.floor(Date.parse(s.replace(' ', 'T') + '+03:00') / 1000);
const MM_RE = /(ликвидн|денежн|рынок денег|накопительн\S* в руб|money|краткосроч|ультракорот)/i;
const isFundRow = (s) => /^IF/.test(s.INSTRID || '') && s.INSTRID !== 'IFA1';
const isShareRow = (s) => !/^IF/.test(s.INSTRID || '');
const cand = async (base, id, interval, days) => {
  const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const js = await j(`${ISS}/engines/${base}/securities/${id}/candles.json?iss.meta=off&interval=${interval}&from=${from}`);
  return tbl(js, 'candles').map((r) => [ts(r.begin), r.open, r.high, r.low, r.close, r.volume]);
};
async function tqbrRows() {
  const js = await j(`${ISS}/engines/stock/markets/shares/boards/TQBR/securities.json?iss.meta=off&iss.only=securities,marketdata&securities.columns=SECID,SHORTNAME,SECNAME,INSTRID,LISTLEVEL,PREVPRICE&marketdata.columns=SECID,LAST,VALTODAY,LASTCHANGEPRC`);
  const md = Object.fromEntries(tbl(js, 'marketdata').map((x) => [x.SECID, x]));
  return tbl(js, 'securities').map((s) => { const m = md[s.SECID] || {}; return { ...s, price: m.LAST || s.PREVPRICE, vol: m.VALTODAY || 0, chg: m.LASTCHANGEPRC ?? 0 }; });
}
async function stocksStep() {
  const list = (await tqbrRows()).filter((s) => isShareRow(s) && [1, 2].includes(s.LISTLEVEL))
    .map((s) => ({ id: s.SECID, name: s.SHORTNAME || s.SECID, board: 'TQBR', level: s.LISTLEVEL, price: s.price, vol: s.vol, chg24: s.chg }))
    .sort((a, b) => b.vol - a.vol).slice(0, 40);
  const jobs = [...list.map((x) => [x.id, '1d', 260]), ...list.slice(0, 15).map((x) => [x.id, '1h', 200]), ['IMOEX', '1d', 260]];
  const load = (id, tf, n) => (id === 'IMOEX' ? cand('stock/markets/index/boards/SNDX', id, 24, 420) : cand('stock/markets/shares/boards/TQBR', id, tf === '1h' ? 60 : 24, tf === '1h' ? 30 : 420)).then((c) => c.slice(-n));
  return await build('stocks', list, jobs, load, 120);
}
async function fundsStep() {
  const rows = await tqbrRows(), all = rows.filter(isFundRow);
  const list = all.map((s) => ({ id: s.SECID, name: (s.SECNAME || s.SHORTNAME || s.SECID).slice(0, 60), board: 'TQBR', level: null, price: s.price, vol: s.vol, chg24: s.chg }))
    .filter((x) => x.price > 0 && !MM_RE.test(x.name)).sort((a, b) => b.vol - a.vol).slice(0, 30);
  note(`funds: на TQBR ${all.length} фондов, после фильтра денежного рынка ${list.length}`);
  const jobs = [...list.map((x) => [x.id, '1d', 260]), ...list.slice(0, 10).map((x) => [x.id, '1h', 200])];
  const load = (id, tf, n) => cand('stock/markets/shares/boards/TQBR', id, tf === '1h' ? 60 : 24, tf === '1h' ? 30 : 420).then((c) => c.slice(-n));
  return await build('funds', list, jobs, load, 120);
}

for (const [name, fn] of [['crypto', cryptoStep], ['stocks', stocksStep], ['funds', fundsStep]]) {
  try { note('ok ' + name + ' ' + (await fn())); } catch (e) { note('FAIL ' + name + ': ' + e.message); }
}
await mkdir('data', { recursive: true });
await writeFile('data/market-status.json', JSON.stringify({ updated: new Date().toISOString(), log }, null, 1));
