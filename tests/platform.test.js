import test from 'node:test';
import assert from 'node:assert/strict';
import { dealCard, depositsText } from '../src/engine/tgcard.js';
import { format } from '../src/engine/tgmsg.js';
import { platformLabel } from '../src/platform.js';

const pos = { id: 'crypto:ADA-USDT:short', symbol: 'ADA-USDT', dir: 'short', qty: 320, entry: 0.1256, stop: 0.1274, tp: 0.1222, feeRate: 0.0005, lev: 5, margin: 8.03, openedAt: 1798410900, fundingRate8h: 0.0001, analysis: { ctx: { score: 89 } } };
const dep = [{ name: 'OKX', cur: 'USDT', budget: 17, realized: 0 }];
const withPlat = (v, fn) => { const old = globalThis.IG_PLATFORM; if (v === undefined) delete globalThis.IG_PLATFORM; else globalThis.IG_PLATFORM = v; try { return fn(); } finally { if (old === undefined) delete globalThis.IG_PLATFORM; else globalThis.IG_PLATFORM = old; } };

test('метка платформы: PC и Web принимаются, всё прочее и отсутствие дают пустую метку', () => {
  assert.equal(withPlat('PC', platformLabel), 'PC');
  assert.equal(withPlat('Web', platformLabel), 'Web');
  assert.equal(withPlat('Mac', platformLabel), '');
  assert.equal(withPlat(undefined, platformLabel), '');
});

test('карточка входа: к бирже добавляется -PC, к строке депозитов PC', () => {
  const k = withPlat('PC', () => dealCard('entry', pos, { broker: 'OKX', no: '001', deposits: dep }));
  assert.match(k.caption, /^Биржа - OKX-PC Сделка №001\n🟢 Автоторговля: вход /);
  assert.match(k.deposits, /Брокер - OKX — 17 USDT \+ 0,00 USDT = 17,00 USDT PC$/);
  assert.match(k.full, /17,00 USDT PC$/);
});

test('карточка выхода и брокер на рублях: метка Web', () => {
  const closed = { ...pos, id: 'moex:KUZB:long', symbol: 'KUZB', name: 'КузнецкийБ', dir: 'long', exit: 0.1, exitT: 1798442138, exitReason: 'tp', net: 5, lev: 1, margin: 0 };
  const k = withPlat('Web', () => dealCard('exit', closed, { broker: 'ВТБ «Мой онлайн», Базовый', no: '002', deposits: [{ name: 'ВТБ', cur: 'RUB', budget: 108000, realized: 0 }] }));
  assert.match(k.caption, /^Брокер - ВТБ «Мой онлайн», Базовый-Web Закрытие сделки №002\n/);
  assert.match(k.deposits, /= 108 000,00 RUB Web$/);
});

test('без метки тексты прежние (тесты и ручной вызов)', () => {
  const k = withPlat(undefined, () => dealCard('entry', pos, { broker: 'OKX', no: '001', deposits: dep }));
  assert.match(k.caption, /^Биржа - OKX Сделка №001\n/);
  assert.match(k.deposits, /17,00 USDT$/);
  assert.equal(withPlat(undefined, () => depositsText(dep)), '💰 Состояние депозитов\nБрокер - OKX — 17 USDT + 0,00 USDT = 17,00 USDT');
});

test('явный параметр platform главнее глобальной метки, пустая строка отключает метку', () => {
  const a = withPlat('PC', () => dealCard('entry', pos, { broker: 'OKX', no: '001', platform: 'Web' }));
  assert.match(a.caption, /^Биржа - OKX-Web Сделка/);
  const b = withPlat('PC', () => dealCard('entry', pos, { broker: 'OKX', no: '001', platform: '' }));
  assert.match(b.caption, /^Биржа - OKX Сделка/);
});

test('запасной текст format: метка в заголовке только если задана', () => {
  assert.match(withPlat('PC', () => format('entry', 'Автоторговля: вход ADA', 'тело', 0)), /^🟢 Автоторговля: вход ADA · PC\n/);
  assert.match(withPlat(undefined, () => format('entry', 'Автоторговля: вход ADA', 'тело', 0)), /^🟢 Автоторговля: вход ADA\n/);
});
