import { getJson } from './net.js';
import { sheetData } from './cloudfx.js';
import { setSpecs } from '../engine/specs.js';
import { TOP_SIZES } from '../engine/cryptosearch.js';
import { altTop, altCandles } from './cryptoalt.js';

// Основной адрес и запасной: с мая 2026 у OKX есть отдельный домен openapi.okx.com
const HOSTS = ['https://openapi.okx.com/api/v5', 'https://www.okx.com/api/v5'];
// Запасной источник цен: публичное зеркало данных Binance. Оно часто открывается там, где OKX закрыт.
// Дальше параллельно пробуются Bybit, KuCoin, MEXC и Gate (cryptoalt.js), и только потом сохранённая копия.
const BIN = 'https://data-api.binance.vision/api/v3';
const BAR = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1D', '1w': '1W', '1M': '1M' };
const STABLE = /^(USDC|DAI|TUSD|FDUSD|USDE|USD1|PYUSD|USDG|EURC|USDT)-/;
const BSTABLE = /^(USDC|FDUSD|TUSD|USDP|DAI|EUR|AEUR|USDE|USD1|PYUSD|BUSD|XUSD)$/;
export const state = { sheet: false, binance: false, alt: '', updated: '' };

const get = async (p) => {
  const j = await getJson(HOSTS[0] + p, { alts: HOSTS.slice(1).map((h) => h + p), validate: (x) => x && x.code !== undefined });
  if (j.code !== '0') throw new Error('OKX ' + j.msg);
  return j.data;
};
const bget = (p, o) => getJson(BIN + p, { validate: (x) => x && typeof x === 'object', ...o });
// closed: false у формирующейся свечи. OKX отдаёт признак подтверждения в девятом поле, Binance время закрытия свечи в седьмом.
const row = (r) => ({ t: Math.floor(+r[0] / 1000), o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], closed: r[8] === undefined ? undefined : String(r[8]) === '1' });
const brow = (r) => ({ t: Math.floor(+r[0] / 1000), o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], closed: Number.isFinite(+r[6]) ? +r[6] < Date.now() : undefined });
const fromSheet = (c) => c.map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }));

// Правила биржи по инструментам: шаг объёма (lotSz), шаг цены (tickSz), минимальный ордер (minSz). Кладутся в реестр правил для расчёта позиции.
// Если загрузить не удалось, расчёт идёт по прежним правилам с предупреждением.
export function parseSpecs(rows) {
  const m = {};
  for (const x of rows || []) if (x && x.instId && x.instId.endsWith('-USDT') && +x.lotSz > 0 && +x.tickSz > 0) m[x.instId] = { lot: +x.lotSz, tick: +x.tickSz, minQty: +x.minSz || 0 };
  return m;
}
let specsLoaded = false;
export async function loadSpecs() {
  if (specsLoaded) return true;
  const m = parseSpecs(await get('/public/instruments?instType=SPOT'));
  if (!Object.keys(m).length) return false;
  setSpecs('crypto', m); specsLoaded = true;
  return true;
}

async function binTop(n) {
  const rows = await bget('/ticker/24hr', { timeout: 15000 });
  if (!Array.isArray(rows)) throw new Error('Binance: неожиданный ответ');
  const out = rows.filter((x) => x.symbol && x.symbol.endsWith('USDT') && x.symbol.length > 4 && !BSTABLE.test(x.symbol.slice(0, -4)))
    .map((x) => ({ id: x.symbol.slice(0, -4) + '-USDT', name: x.symbol.slice(0, -4), price: +x.lastPrice, vol: +x.quoteVolume, chg24: +x.priceChangePercent }))
    .filter((x) => x.price > 0 && x.vol > 0).sort((a, b) => b.vol - a.vol).slice(0, n);
  if (out.length < 5) throw new Error('Binance: пустой список');
  return out;
}
async function binCandles(id, tf, limit) {
  const rows = await bget(`/klines?symbol=${id.replace('-', '')}&interval=${tf}&limit=${Math.min(limit, 1000)}`);
  if (!Array.isArray(rows) || !rows.length) throw new Error('Binance: нет свечей ' + id);
  return rows.map(brow);
}

// Размер списка крипты выбирается в «Общем анализе» (50, 100, 300 или 600, cryptotop.js): значение хранится на устройстве
// и применяется, когда вызов просит стандартные 100. Другие значения n остаются как были. Размеры берутся из общего ядра (engine/cryptosearch.js).
export const CRYPTO_TOPS = TOP_SIZES;
export function cryptoTop() { try { const v = +localStorage.getItem('ig_crypto_top'); return CRYPTO_TOPS.includes(v) ? v : 100; } catch { return 100; } }
// След последней загрузки списка (только наблюдение, на результат не влияет): откуда список, сколько пар пришло, сколько осталось после -USDT и стейблов,
// сколько взято (list) и какие монеты остались за пределом топ-N (cutIds). У запасных источников raw и usdt неизвестны (null).
export const lastTop = { at: 0, source: '', raw: null, usdt: null, n: 0, list: [], cutIds: [] };
const trace = (source, raw, usdt, n, list, cut = []) => { lastTop.at = Date.now(); lastTop.source = source; lastTop.raw = raw; lastTop.usdt = usdt; lastTop.n = n; lastTop.list = list; lastTop.cutIds = cut.map((x) => x.id); };
export async function topUsdt(n0 = 100, opt = {}) {
  const n = n0 === 100 ? cryptoTop() : n0;
  try {
    const rows = await get('/market/tickers?instType=SPOT');
    await loadSpecs().catch(() => false);
    const all = rows.filter((x) => x.instId.endsWith('-USDT') && !STABLE.test(x.instId))
      .map((x) => ({ id: x.instId, name: x.instId.replace('-USDT', ''), price: +x.last, vol: +x.volCcy24h, chg24: (+x.last / +x.open24h - 1) * 100 }))
      .sort((a, b) => b.vol - a.vol);
    const out = all.slice(0, n);
    trace('OKX', rows.length, all.length, n, out, all.slice(n));
    return out;
  } catch (e) {
    if (opt.live) throw e;
    try {
      const r = await Promise.any([binTop(n).then((x) => ({ x, src: 'Binance' })), altTop(n)]);
      if (r.src === 'Binance') state.binance = true; else state.alt = r.src;
      trace(r.src, null, null, n, r.x);
      return r.x;
    } catch { /* дальше копия */ }
    try { const d = await sheetData('crypto'); state.sheet = true; state.updated = d.updated; const out = d.list.slice(0, n); trace('Копия', null, null, n, out); return out; } catch (e2) { throw new Error(e.message + '. Binance, Bybit, KuCoin, MEXC, Gate и копия недоступны: ' + e2.message); }
  }
}

export async function candles(id, tf, limit = 300, opt = {}) {
  try {
    const rows = await get(`/market/candles?instId=${id}&bar=${BAR[tf]}&limit=${limit}`);
    return rows.reverse().map(row);
  } catch (e) {
    if (opt.live) throw e;
    try {
      const r = await Promise.any([binCandles(id, tf, limit).then((x) => ({ x, src: 'Binance' })), altCandles(id, tf, limit)]);
      if (r.src === 'Binance') state.binance = true; else state.alt = r.src;
      return r.x;
    } catch { /* дальше копия */ }
    try {
      const d = await sheetData('crypto'), a = d.candles[id + '|' + tf];
      if (a && a.length) { state.sheet = true; state.updated = d.updated; return fromSheet(a); }
    } catch { /* нет копии */ }
    throw e;
  }
}

export function liveMulti(id, tfs, onCandle) {
  const ws = new WebSocket('wss://ws.okx.com:8443/ws/v5/business');
  const byChannel = Object.fromEntries(tfs.map((tf) => ['candle' + BAR[tf], tf]));
  ws.onopen = () => ws.send(JSON.stringify({ op: 'subscribe', args: tfs.map((tf) => ({ channel: 'candle' + BAR[tf], instId: id })) }));
  ws.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      if (m.data && m.data[0] && m.arg) onCandle(byChannel[m.arg.channel], row(m.data[0]));
    } catch { /* ignore */ }
  };
  return () => ws.close();
}

export const live = (id, tf, cb) => liveMulti(id, [tf], (_, c) => cb(c));
