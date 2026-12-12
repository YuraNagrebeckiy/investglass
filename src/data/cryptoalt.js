// Запасные источники по крипте, когда OKX и Binance недоступны: публичные API бирж Bybit, KuCoin, MEXC и Gate.
// Запросы идут параллельно, побеждает первый успешный ответ. Цены Яндекс Финансов и Google Финансов напрямую получить нельзя:
// у них нет открытого API для сайтов, а страницы закрыты от чтения из браузера, поэтому берутся биржевые источники.
// Цены немного отличаются от OKX, источник виден в строке состояния.
import { getJson } from './net.js';

const SEC = { '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2592000 };
const NOSTABLE = /^(USDC|DAI|TUSD|FDUSD|USDE|USD1|PYUSD|USDG|EURC|USDT|BUSD|USDP|XUSD|AEUR|EUR)$/;
const LEVER = /(\d+[LS]|UP|DOWN|BULL|BEAR)$/;
const num = (x) => +x;
const clean = (rows) => rows.filter((x) => x.price > 0 && x.vol > 0 && !NOSTABLE.test(x.name) && !LEVER.test(x.name)).sort((a, b) => b.vol - a.vol);
const fin = (tf, t, o, h, l, c, v) => ({ t, o: num(o), h: num(h), l: num(l), c: num(c), v: num(v), closed: t + SEC[tf] <= Date.now() / 1000 });
const asc = (a) => a.sort((x, y) => x.t - y.t);

export const parse = {
  bybitTop: (j) => clean(((j.result && j.result.list) || []).filter((x) => x.symbol.endsWith('USDT')).map((x) => ({ id: x.symbol.slice(0, -4) + '-USDT', name: x.symbol.slice(0, -4), price: num(x.lastPrice), vol: num(x.turnover24h), chg24: num(x.price24hPcnt) * 100 }))),
  bybitCandles: (j, tf) => asc(((j.result && j.result.list) || []).map((r) => fin(tf, Math.floor(r[0] / 1000), r[1], r[2], r[3], r[4], r[5]))),
  kucoinTop: (j) => clean(((j.data && j.data.ticker) || []).filter((x) => x.symbol.endsWith('-USDT')).map((x) => ({ id: x.symbol, name: x.symbol.slice(0, -5), price: num(x.last), vol: num(x.volValue), chg24: num(x.changeRate) * 100 }))),
  kucoinCandles: (j, tf) => asc((j.data || []).map((r) => fin(tf, +r[0], r[1], r[3], r[4], r[2], r[5]))),
  mexcTop: (j) => clean((Array.isArray(j) ? j : []).filter((x) => x.symbol && x.symbol.endsWith('USDT') && x.symbol.length > 4).map((x) => ({ id: x.symbol.slice(0, -4) + '-USDT', name: x.symbol.slice(0, -4), price: num(x.lastPrice), vol: num(x.quoteVolume), chg24: num(x.priceChangePercent) }))),
  mexcCandles: (j, tf) => asc((Array.isArray(j) ? j : []).map((r) => fin(tf, Math.floor(r[0] / 1000), r[1], r[2], r[3], r[4], r[5]))),
  gateTop: (j) => clean((Array.isArray(j) ? j : []).filter((x) => x.currency_pair && x.currency_pair.endsWith('_USDT')).map((x) => ({ id: x.currency_pair.replace('_', '-'), name: x.currency_pair.slice(0, -5), price: num(x.last), vol: num(x.quote_volume), chg24: num(x.change_percentage) }))),
  gateCandles: (j, tf) => asc((Array.isArray(j) ? j : []).map((r) => fin(tf, +r[0], r[5], r[3], r[4], r[2], r[6]))),
};

const BYBIT = { '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '1d': 'D', '1w': 'W', '1M': 'M' };
const KUCOIN = { '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1hour', '4h': '4hour', '1d': '1day', '1w': '1week', '1M': '1month' };
const MEXC = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '60m', '4h': '4h', '1d': '1d', '1w': '1W', '1M': '1M' };
const GATE = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '7d', '1M': '30d' };
const ok = (x) => x && typeof x === 'object';
const g = (u) => getJson(u, { validate: ok, timeout: 8000 });

export const SOURCES = [
  { name: 'Bybit', top: () => g('https://api.bybit.com/v5/market/tickers?category=spot').then(parse.bybitTop),
    candles: (id, tf, n) => g(`https://api.bybit.com/v5/market/kline?category=spot&symbol=${id.replace('-', '')}&interval=${BYBIT[tf]}&limit=${Math.min(n, 1000)}`).then((j) => parse.bybitCandles(j, tf)) },
  { name: 'KuCoin', top: () => g('https://api.kucoin.com/api/v1/market/allTickers').then(parse.kucoinTop),
    candles: (id, tf) => g(`https://api.kucoin.com/api/v1/market/candles?type=${KUCOIN[tf]}&symbol=${id}`).then((j) => parse.kucoinCandles(j, tf)) },
  { name: 'MEXC', top: () => g('https://api.mexc.com/api/v3/ticker/24hr').then(parse.mexcTop),
    candles: (id, tf, n) => g(`https://api.mexc.com/api/v3/klines?symbol=${id.replace('-', '')}&interval=${MEXC[tf]}&limit=${Math.min(n, 500)}`).then((j) => parse.mexcCandles(j, tf)) },
  { name: 'Gate', top: () => g('https://api.gateio.ws/api/v4/spot/tickers').then(parse.gateTop),
    candles: (id, tf, n) => g(`https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${id.replace('-', '_')}&interval=${GATE[tf]}&limit=${Math.min(n, 1000)}`).then((j) => parse.gateCandles(j, tf)) },
];

// Побеждает первый источник, который вернул данные. src: название источника для строки состояния.
const race = (fn, minLen) => Promise.any(SOURCES.map((s) => fn(s).then((x) => { if (!x || x.length < minLen) throw new Error(s.name + ': пустой ответ'); return { x, src: s.name }; })));
export const altTop = (n = 100) => race((s) => s.top(), 5).then((r) => ({ x: r.x.slice(0, n), src: r.src }));
export const altCandles = (id, tf, limit = 300) => race((s) => s.candles(id, tf, limit), 2).then((r) => ({ x: r.x.slice(-limit), src: r.src }));
