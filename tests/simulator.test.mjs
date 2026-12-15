import assert from 'node:assert/strict';
import { newAccount, openPosition, advance, settle, equity, signalKey, assetKey } from '../src/engine/simulator.js';
import { createStore, memoryBackend } from '../src/store/simstore.js';

const close = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} != ${b}`);
const C = (t, o, h, l, c = o) => ({ t, o, h, l, c, v: 1000, closed: true });
const H = 3600, SIG = 1000, F = SIG + H; // свеча сигнала и свеча входа
const dec = (o = {}) => ({ market: 'crypto', id: 'BTC-USDT', name: 'BTC', hz: 'mid', dir: 'long', signalT: SIG, plan: { atr: 2, stopK: 2, tpK: 4, tf: '4h' }, analysis: { core: 'core-1', verdict: 'LONG' }, feeRate: 0.001, ...o });
const base = [C(SIG, 99, 100, 98, 100), C(F, 100, 101, 99.5, 100.5)];
const A0 = () => newAccount(10000, { now: 0 });

// 1. Вход: цена открытия следующей свечи плюс проскальзывание, уровни от фактического входа, риск 1 % капитала
const r = openPosition(A0(), [], dec(), base);
assert.equal(r.ok, true); const p = r.position;
close(p.entry, 100 * 1.0005); close(p.stop, p.entry - 4); close(p.tp, p.entry + 8); assert.equal(p.fillT, F); assert.equal(p.id, signalKey(dec()));
close(r.account.cash, 10000 - p.qty * p.entry - p.feeIn, 1e-6, 'cash'); assert.ok(p.qty * p.entry < 10000);
close(p.riskAmount, 100);
// 2. Short по умолчанию выключен, при включении уровни зеркальны
assert.equal(openPosition(A0(), [], dec({ dir: 'short' }), base).reason, 'short_disabled');
const rs = openPosition(A0(), [], dec({ dir: 'short' }), base, { allowShort: true });
assert.equal(rs.ok, true); assert.ok(rs.position.stop > rs.position.entry && rs.position.tp < rs.position.entry); close(rs.position.entry, 100 * (1 - 0.0005));
// 3. Дубли
assert.equal(openPosition(r.account, [p], dec(), base).reason, 'duplicate');
assert.equal(openPosition(r.account, [p], dec({ hz: 'long', signalT: SIG + 5 * H }), [...base, C(SIG + 6 * H, 100, 101, 99)]).reason, 'already_open');
// 4. Свеча входа ещё не закрылась
const pend = openPosition(A0(), [], dec(), [base[0]]); assert.equal(pend.reason, 'no_fill_candle'); assert.equal(pend.pending, true);
// 5. Тейк
let a = advance(p, [...base, C(F + H, 101, 109, 100, 108)]);
assert.equal(a.closed, true); assert.equal(a.position.exitReason, 'tp'); close(a.position.exit, p.tp);
close(a.position.net, (p.tp - p.entry) * p.qty - p.feeIn - p.qty * p.tp * p.feeRate);
// 6. Стоп, потеря близка к риску
a = advance(p, [...base, C(F + H, 100, 100.5, 96, 97)]);
assert.equal(a.position.exitReason, 'stop'); close(a.position.exit, p.stop * (1 - 0.0005));
assert.ok(a.position.pnlR < -0.99 && a.position.pnlR > -1.05, 'pnlR ' + a.position.pnlR);
// 7. Оба уровня в одной свече: считается стоп
a = advance(p, [...base, C(F + H, 100, 110, 95, 100)]); assert.equal(a.position.exitReason, 'stop');
// 8. Гэп за стопом: выход по открытию, убыток больше риска
a = advance(p, [...base, C(F + H, 94, 95, 93, 94)]);
assert.equal(a.position.exitReason, 'stop_gap'); close(a.position.exit, 94 * (1 - 0.0005)); assert.ok(a.position.pnlR < -1.2);
// 9. Гэп за тейком: выход по открытию
a = advance(p, [...base, C(F + H, 110, 111, 109, 110)]); assert.equal(a.position.exitReason, 'tp_gap'); close(a.position.exit, 110);
// 10. На свече входа гэпа нет, но стоп внутри свечи работает
a = advance(p, [base[0], C(F, 100, 101, 95, 96)]); assert.equal(a.position.exitReason, 'stop');
// 11. Short: стоп выше входа
a = advance(rs.position, [...base, C(F + H, 100, 105, 99, 104)]); assert.equal(a.position.exitReason, 'stop'); assert.ok(a.position.net < 0);
// 12. Бюджет и учёт: деньги возвращаются с результатом
const settled = settle(r.account, advance(p, [...base, C(F + H, 101, 109, 100, 108)]).position);
const closedNet = advance(p, [...base, C(F + H, 101, 109, 100, 108)]).position.net;
close(settled.cash, 10000 + closedNet, 1e-6, 'cash after close'); close(settled.realized, closedNet);
assert.equal(openPosition({ ...A0(), cash: 0 }, [], dec(), base).reason, 'no_budget');
const small = openPosition({ ...A0(), cash: 500 }, [], dec(), base, { equity: 10000 }); assert.equal(small.ok, true); assert.equal(small.position.capped, true); assert.ok(small.account.cash >= -1e-9);
close(equity(r.account, [p], () => p.entry + 2), 10000 - p.feeIn + 2 * p.qty, 1e-6, 'equity');
// 13. Время удержания
const rt = openPosition(A0(), [], dec(), base, { maxHoldBars: 3 });
a = advance(rt.position, [...base, C(F + H, 100, 101, 99.5), C(F + 2 * H, 100, 101, 99.5, 100.2)]);
assert.equal(a.closed, true); assert.equal(a.position.exitReason, 'time'); assert.equal(a.position.bars, 3);
// 14. Дыра в истории: позиция не закрывается молча
const old = { ...p, lastT: F + 5 * H, bars: 5 };
a = advance(old, [C(F + 50 * H, 100, 101, 99)]); assert.equal(a.position.status, 'review'); assert.equal(a.closed, false);

// 15. Хранилище: перезапуск и пауза дают тот же результат, что непрерывная работа
const later = [...base, C(F + H, 100.5, 101, 100), C(F + 2 * H, 101, 102, 100.5), C(F + 3 * H, 102, 109, 101, 108)];
async function openIn(store) { await store.initAccount(10000, { now: 0 }); const acc = await store.getAccount(), o = openPosition(acc, [], dec(), base); await store.commitOpen({ account: o.account, position: o.position, decision: { key: o.position.id, market: 'crypto', id: 'BTC-USDT' } }); return o.position; }
const s1 = createStore(memoryBackend()); await openIn(s1);
const t1 = await s1.tick(async () => later.slice(0, 3), { now: 100000 });
assert.equal(t1.events.length, 0); assert.equal((await s1.listPositions('open')).length, 1);
const dump = JSON.parse(JSON.stringify(await s1.exportAll()));
const s2 = createStore(memoryBackend()); await s2.importAll(dump);
const t2 = await s2.tick(async () => later, { now: 100000 + 7200 * 24 });
assert.equal(t2.pausedSec, null); // в новой базе отметки прошлого прохода нет
assert.equal(t2.events[0].type, 'tp');
const s3 = createStore(memoryBackend()); await openIn(s3);
await s3.tick(async () => later, { now: 100000 });
const fin2 = (await s2.listPositions('closed'))[0], fin3 = (await s3.listPositions('closed'))[0];
close(fin2.net, fin3.net); assert.equal(fin2.exitT, fin3.exitT); close((await s2.getAccount()).cash, (await s3.getAccount()).cash);
const t4 = await s3.tick(async () => later, { now: 100000 + 86400e3 }); assert.equal(t4.pausedSec, 86400); assert.equal(t4.events.length, 0);
// 16. Журнал решений без дублей, резервная копия проверяется
const rec = { key: 'k1', kind: 'skip', at: 5, reason: 'short_disabled' };
await s3.logDecision(rec); await s3.logDecision(rec); assert.equal((await s3.listDecisions()).filter((x) => x.key === 'k1').length, 1);
await assert.rejects(() => s3.importAll({ version: 'x', accounts: [], positions: [], decisions: [] }));
await assert.rejects(() => s3.importAll({ version: 'sim-1', accounts: [{}], positions: [], decisions: [] }));
console.log('simulator OK', fin2.exitReason, fin2.net.toFixed(2));
