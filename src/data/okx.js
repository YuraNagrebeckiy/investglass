import { getJson } from './net.js';
import { sheetSet } from './cloudfx.js';

const API = 'https://www.okx.com/api/v5';
const BAR = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1D', '1w': '1W', '1M': '1M' };
const STABLE = /^(USDC|DAI|TUSD|FDUSD|USDE|USD1|PYUSD|USDG|EURC|USDT)-/;
export const copy = { on: false, updated: '', until: 0 };

const get = async (p) => {
  const j = await getJson(API + p, { validate: (x) => x && x.code !== undefined });
  if (j.code !== '0') throw new Error('OKX ' + j.msg);
  return j.data;
};
const row = (r) => ({ t: Math.floor(+r[0] / 1000), o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] });
const fromCopy = async () => { const s = await sheetSet('crypto'); copy.on = true; copy.updated = s.updated; return s; };
const unpack = (a) => a.map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }));

export async function topUsdt(n = 100, opt = {}) {
  try {
    const rows = await get('/market/tickers?instType=SPOT');
    copy.until = 0;
    return rows.filter((x) => x.instId.endsWith('-USDT') && !STABLE.test(x.instId))
      .map((x) => ({ id: x.instId, name: x.instId.replace('-USDT', ''), price: +x.last, vol: +x.volCcy24h, chg24: (+x.last / +x.open24h - 1) * 100 }))
      .sort((a, b) => b.vol - a.vol).slice(0, n);
  } catch (e) {
    if (opt.live) throw e;
    try { const s = await fromCopy(); copy.until = Date.now() + 10 * 60e3; return s.list.slice(0, n); } catch (e2) { throw new Error(e.message + '. Копия в таблице: ' + e2.message); }
  }
}

// Пока список взят из копии, свечи сначала ищутся там же: без ожидания недоступной сети на каждой монете.
export async function candles(id, tf, limit = 300, opt = {}) {
  if (!opt.live && Date.now() < copy.until) {
    try {
      const a = (await fromCopy()).candles[id + '|' + tf];
      if (a && a.length) return unpack(a);
    } catch { /* пробуем сеть */ }
  }
  try {
    const rows = await get(`/market/candles?instId=${id}&bar=${BAR[tf]}&limit=${limit}`);
    return rows.reverse().map(row);
  } catch (e) {
    if (opt.live) throw e;
    try {
      const a = (await fromCopy()).candles[id + '|' + tf];
      if (a && a.length) return unpack(a);
    } catch { /* нет копии */ }
    throw e;
  }
}

// Живой поток через WebSocket; если он закрыт на подключении, свечи обновляются опросом раз в минуту.
export function liveMulti(id, tfs, onCandle) {
  const byChannel = Object.fromEntries(tfs.map((tf) => ['candle' + BAR[tf], tf]));
  let ws = null, poll = 0, wt = 0, got = false, closed = false;
  const startPoll = () => {
    if (poll || closed) return;
    const tick = async () => {
      for (const tf of tfs) {
        try { const a = await candles(id, tf, 3, { live: true }); const l = a[a.length - 1]; if (l) onCandle(tf, l); } catch { /* следующая попытка через минуту */ }
      }
    };
    tick(); poll = setInterval(tick, 60000);
  };
  try {
    ws = new WebSocket('wss://ws.okx.com:8443/ws/v5/business');
    ws.onopen = () => ws.send(JSON.stringify({ op: 'subscribe', args: tfs.map((tf) => ({ channel: 'candle' + BAR[tf], instId: id })) }));
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data);
        if (m.data && m.data[0] && m.arg) { got = true; onCandle(byChannel[m.arg.channel], row(m.data[0])); }
      } catch { /* ignore */ }
    };
    ws.onerror = startPoll;
    ws.onclose = () => { if (!closed) startPoll(); };
    wt = setTimeout(() => { if (!got) startPoll(); }, 7000);
  } catch { startPoll(); }
  return () => { closed = true; clearTimeout(wt); clearInterval(poll); try { if (ws) ws.close(); } catch { /* closed */ } };
}

export const live = (id, tf, cb) => liveMulti(id, [tf], (_, c) => cb(c));
