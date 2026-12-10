import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { check } from '../workers/quotes-proxy/worker.js';
import { viaOwn } from '../src/data/net.js';

const O = 'https://yuranagrebeckiy.github.io', A = [O];
const u = (t) => 'https://p.example/?url=' + encodeURIComponent(t);

test('пропускает разрешённые источники и пути', () => {
  for (const t of ['https://iss.moex.com/iss/engines/stock/markets/shares/boards/TQBR/securities.json', 'https://www.cbr-xml-daily.ru/daily_json.js', 'https://www.cbr-xml-daily.ru/archive/2026/12/09/daily_json.js', 'https://openapi.okx.com/api/v5/market/tickers?instType=SPOT', 'https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h']) {
    const c = check(u(t), 'GET', O, A);
    assert.equal(c.ok, true, t); assert.equal(c.target, new URL(t).toString());
  }
});

test('отклоняет чужие хосты, пути, схемы и порты', () => {
  for (const t of ['https://evil.example/iss/x', 'https://iss.moex.com/other', 'http://iss.moex.com/iss/x', 'https://iss.moex.com:8443/iss/x', 'https://user:pw@iss.moex.com/iss/x', 'https://www.okx.com/api/v5/account/balance', 'https://iss.moex.com.evil.example/iss/x']) {
    assert.notEqual(check(u(t), 'GET', O, A).ok, true, t);
  }
});

test('проверяет сайт-источник и метод', () => {
  const t = 'https://iss.moex.com/iss/x.json';
  assert.equal(check(u(t), 'GET', 'https://evil.example', A).status, 403);
  assert.equal(check(u(t), 'GET', null, A).status, 403);
  assert.equal(check(u(t), 'POST', O, A).status, 405);
  assert.equal(check(u(t), 'GET', O, []).status, 403);
  assert.equal(check('https://p.example/', 'GET', O, A).status, 400);
  assert.equal(check('https://p.example/', 'OPTIONS', O, A).preflight, true);
});

test('Worker: чужой сайт получает 403 без CORS-заголовка, свой сайт получает заголовок', async () => {
  const env = { ALLOWED_ORIGINS: O };
  const bad = await worker.fetch(new Request(u('https://iss.moex.com/iss/x.json'), { headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(bad.status, 403); assert.equal(bad.headers.get('Access-Control-Allow-Origin'), null);
  const pre = await worker.fetch(new Request(u('https://iss.moex.com/iss/x.json'), { method: 'OPTIONS', headers: { Origin: O } }), env);
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('Access-Control-Allow-Origin'), O);
});

test('viaOwn собирает адрес запроса к своему прокси', () => {
  assert.equal(viaOwn('https://p.example', 'https://iss.moex.com/iss/a?b=1'), 'https://p.example/?url=' + encodeURIComponent('https://iss.moex.com/iss/a?b=1'));
});
