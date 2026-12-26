// Ранние свечи OKX для сопровождения позиций после долгого отсутствия (логика: engine/deephistory.js).
// olderCandles: свечи старше beforeSec (метка в секундах) из архива OKX, до 100 штук за запрос, по возрастанию времени.
// candlesSince: свежие 300 свечей плюс более ранние до момента sinceSec (секунды), для сделок журнала старше 10 дней.
import { getJson } from './net.js';
import { candles } from './okx.js';
import { deepenTrack } from '../engine/deephistory.js';

const HOSTS = ['https://openapi.okx.com/api/v5', 'https://www.okx.com/api/v5'];
const BAR = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1D', '1w': '1W', '1M': '1M' };
const row = (r) => ({ t: Math.floor(+r[0] / 1000), o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], closed: r[8] === undefined ? undefined : String(r[8]) === '1' });

export async function olderCandles(id, tf, beforeSec) {
  if (!BAR[tf]) throw new Error('таймфрейм недоступен');
  const p = `/market/history-candles?instId=${id}&bar=${BAR[tf]}&after=${Math.floor(beforeSec) * 1000}&limit=100`;
  const j = await getJson(HOSTS[0] + p, { alts: HOSTS.slice(1).map((h) => h + p), validate: (x) => x && x.code !== undefined });
  if (j.code !== '0') throw new Error('OKX ' + j.msg);
  return j.data.reverse().map(row);
}

export async function candlesSince(id, tf, sinceSec) {
  const cs = await candles(id, tf, 300);
  return deepenTrack({ id: `since:${id}:${sinceSec}`, tf, openedAt: sinceSec, market: 'crypto', symbol: id }, cs, (_p, t) => olderCandles(id, tf, t));
}
