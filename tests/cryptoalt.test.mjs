import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/data/cryptoalt.js';

test('Bybit: свечи приходят от новых к старым и переворачиваются, список без стейблкоинов', () => {
  const c = parse.bybitCandles({ result: { list: [['1700003600000', '2', '3', '1', '2.5', '10', '25'], ['1700000000000', '1', '2', '0.5', '2', '8', '16']] } }, '1h');
  assert.deepEqual(c.map((x) => x.t), [1700000000, 1700003600]); assert.deepEqual([c[0].o, c[0].h, c[0].l, c[0].c, c[0].v], [1, 2, 0.5, 2, 8]); assert.equal(c[0].closed, true);
  const top = parse.bybitTop({ result: { list: [{ symbol: 'BTCUSDT', lastPrice: '100', turnover24h: '500', price24hPcnt: '0.02' }, { symbol: 'USDCUSDT', lastPrice: '1', turnover24h: '900', price24hPcnt: '0' }, { symbol: 'ETHUSDT', lastPrice: '10', turnover24h: '300', price24hPcnt: '-0.01' }, { symbol: 'BTCUSDC', lastPrice: '1', turnover24h: '9', price24hPcnt: '0' }] } });
  assert.deepEqual(top.map((x) => x.id), ['BTC-USDT', 'ETH-USDT']); assert.equal(top[0].chg24, 2);
});

test('KuCoin: порядок полей время, открытие, закрытие, максимум, минимум', () => {
  const c = parse.kucoinCandles({ data: [['1700003600', '2', '2.5', '3', '1', '10', '25'], ['1700000000', '1', '2', '2', '0.5', '8', '16']] }, '1h');
  assert.deepEqual([c[0].t, c[0].o, c[0].c, c[0].h, c[0].l], [1700000000, 1, 2, 2, 0.5]);
  const top = parse.kucoinTop({ data: { ticker: [{ symbol: 'SOL-USDT', last: '20', volValue: '700', changeRate: '0.05' }, { symbol: 'BTC3L-USDT', last: '1', volValue: '999', changeRate: '0' }, { symbol: 'SOL-BTC', last: '1', volValue: '1', changeRate: '0' }] } });
  assert.deepEqual(top.map((x) => x.id), ['SOL-USDT']); assert.equal(top[0].chg24, 5);
});

test('MEXC и Gate: формат как у Binance и порядок полей Gate (время, объём в котируемой, закрытие, максимум, минимум, открытие)', () => {
  const m = parse.mexcCandles([[1700000000000, '1', '2', '0.5', '2', '8', 0]], '1h');
  assert.deepEqual([m[0].t, m[0].o, m[0].h, m[0].l, m[0].c], [1700000000, 1, 2, 0.5, 2]);
  const g = parse.gateCandles([['1700000000', '16', '2', '2', '0.5', '1', '8']], '1h');
  assert.deepEqual([g[0].o, g[0].h, g[0].l, g[0].c, g[0].v], [1, 2, 0.5, 2, 8]);
  assert.deepEqual(parse.gateTop([{ currency_pair: 'ADA_USDT', last: '0.5', quote_volume: '100', change_percentage: '1.5' }]).map((x) => x.id), ['ADA-USDT']);
});
