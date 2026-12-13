import assert from 'node:assert/strict';
import { backtest } from '../src/engine/backtest.js';
import { PRESETS, lights } from '../src/engine/signal.js';
function rng(seed){ let a=seed>>>0; return ()=>{ a=(a+0x6D2B79F5)>>>0; let t=Math.imul(a^(a>>>15),1|a); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; }; }
function walk(n, drift, noise, seed){ const R=rng(seed); let p=100; const cs=[]; for(let i=0;i<n;i++){ const o=p; const c=o*(1+drift+(R()-0.5)*noise); const h=Math.max(o,c)*(1+R()*noise/3), l=Math.min(o,c)*(1-R()*noise/3); cs.push({t:i,o,h,l,c,v:1000+R()*500}); p=c; } return cs; }
const P = { ...PRESETS.crypto };
const up = walk(400, 0.002, 0.03, 7);
const r = backtest(up, 'long', P);
assert.ok(r.n > 0, 'в росте должны быть сигналы: ' + r.n);
assert.equal(r.tp + r.stop + r.time, r.n);
assert.ok(r.trades.every((t) => Number.isFinite(t.R)));
assert.ok(r.winRate >= 0 && r.winRate <= 1);
// короткий ряд: нет сделок и нет ошибок
const few = backtest(up.slice(0, 40), 'long', P);
assert.equal(few.n, 0); assert.ok(few.small);
// консервативность: свеча после сигнала с задетыми стопом и тейком считается стопом
const mod = up.map((c) => ({ ...c }));
const base = backtest(up, 'long', P, { fee: 0 });
const b0 = base.trades[0];
const A = lights(up.slice(0, b0.i + 1), 'long', P).atr;
mod[b0.i + 1] = { ...mod[b0.i + 1], l: b0.entry - 2 * A - 1, h: b0.entry + 3 * A + 1 };
const both = backtest(mod, 'long', P, { fee: 0 });
assert.equal(both.trades[0].out, 'stop'); assert.equal(both.trades[0].bars, 1);
assert.ok(Math.abs(both.trades[0].R + 1) < 1e-9, 'стоп без комиссии даёт ровно -1R: ' + both.trades[0].R);
// тейк без комиссии даёт +1.5R при 2 и 3 ATR
const tp1 = base.trades.find((t) => t.out === 'tp');
if (tp1) assert.ok(Math.abs(tp1.R - 1.5) < 1e-9, 'тейк: ' + tp1.R);
// комиссия уменьшает результат
const withFee = backtest(up, 'long', P, { fee: 0.001 });
assert.ok(withFee.sumR < base.sumR);
// short на сильном росте даёт меньше сигналов, чем long
assert.ok(backtest(up, 'short', P).n <= r.n);
console.log('n', r.n, 'win', (r.winRate*100).toFixed(0)+'%', 'avgR', r.avgR.toFixed(2), 'tp/stop/time', r.tp, r.stop, r.time, 'dd', r.maxDrawdownR.toFixed(1));
console.log('OK');
