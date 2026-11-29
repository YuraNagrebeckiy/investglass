import { getJson } from './net.js';
import { sheetCopy } from './copy.js';

const HOSTS = ['https://openapi.okx.com', 'https://www.okx.com'];
const BAR = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1D', '1w': '1W', '1M': '1M' };
const STABLE = /^(USDC|DAI|TUSD|FDUSD|USDE|USD1|PYUSD|USDG|EURC|USDT)-/;
export const usedCopy = { on: false, updated: '' };

const get = async (p) => {
  const urls = HOSTS.map((h) => h + '/api/v5' + p);
  const j = await getJson(urls[0], { validate: (x) => x && x.code !== undefined, alts: urls.slice(1) });
  if (j.code !== '0') throw new Error('OKX ' + j.msg);
  return j.data;
};

const row = (r) => ({ t: Math.floor(+r[0] / 1000), o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] });
const unpack = (a) => a.map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }));

export async function topUsdt(n = 100, opt = {}) {
  try {
    const rows = await get('/market/tickers?instType=SPOT');
    return rows.filter((x) => x.instId.endsWith('-USDT') && !STABLE.test(x.instId))
      .map((x) => ({ id: x.instId, name: x.instId.replace('-USDT', ''), price: +x.last, vol: +x.volCcy24h, chg24: (+x.last / +x.open24h - 1) * 100 }))
      .sort((a, b) => b.vol - a.vol).slice(0, n);
  } catch (e) {
    if (opt.live) throw e;
    try {
      const sh = await sheetCopy('crypto');
      usedCopy.on = true; usedCopy.updated = sh.updated;
      return sh.list.slice(0, n);
    } catch (e2) { throw new Error(e.message + ' Копия в таблице: ' + e2.message + '.'); }
  }
}

export async function candles(id, tf, limit = 300, opt = {}) {
  try {
    const rows = await get(`/market/candles?instId=${id}&bar=${BAR[tf]}&limit=${limit}`);
    return rows.reverse().map(row);
  } catch (e) {
    if (opt.live) throw e;
    try {
      const sh = await sheetCopy('crypto'), a = sh.candles[id + '|' + tf];
      if (a && a.length) { usedCopy.on = true; usedCopy.updated = sh.updated; return unpack(a); }
    } catch { /* копии нет */ }
    throw e;
  }
}

export function liveMulti(id, tfs, onCandle, onFail) {
  let ws, got = false, failed = false;
  const fail = () => { if (!got && !failed) { failed = true; if (onFail) onFail(); } };
  try { ws = new WebSocket('wss://ws.okx.com:8443/ws/v5/business'); } catch { fail(); return () => {}; }
  const byChannel = Object.fromEntries(tfs.map((tf) => ['candle' + BAR[tf], tf]));
  ws.onopen = () => ws.send(JSON.stringify({ op: 'subscribe', args: tfs.map((tf) => ({ channel: 'candle' + BAR[tf], instId: id })) }));
  ws.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      if (m.data && m.data[0] && m.arg) { got = true; onCandle(byChannel[m.arg.channel], row(m.data[0])); }
    } catch { /* ignore */ }
  };
  ws.onerror = fail; ws.onclose = fail;
  return () => { try { ws.close(); } catch { /* ignore */ } };
}

export const live = (id, tf, cb, onFail) => liveMulti(id, [tf], (_, c) => cb(c), onFail);
