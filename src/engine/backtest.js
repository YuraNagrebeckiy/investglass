// Проверка на истории: как вели себя прошлые сигналы «все три светофора зелёные» на выбранном таймфрейме этого же актива.
// Вход по закрытию свечи с сигналом, стоп и тейк в ATR, как в плане сделки. Если за одну свечу задеты и стоп, и тейк, считается стоп (осторожно).
// Если за maxBars свечей ни стоп, ни тейк не задеты, сделка закрывается по закрытию последней свечи окна. Комиссия берётся с входа и выхода.
// Это описание прошлого на малой выборке: оно не обещает такой же результат в будущем.
import { lights, minBars } from './signal.js';

export function backtest(candles, dir, preset, o = {}) {
  const { stopK = 2, tpK = 3, maxBars = 30, fee = 0.001 } = o;
  const n = candles ? candles.length : 0, d = dir === 'short' ? -1 : 1, need = Math.max(minBars(preset), 60);
  const trades = [];
  let skippedOpen = false;
  if (n > need + 5) {
    let i = need;
    while (i < n - 1) {
      const L = lights(candles.slice(0, i + 1), dir, preset);
      if (L.macd === 'green' && L.ema === 'green' && L.rsi === 'green' && L.atr > 0) {
        const entry = candles[i].c, risk = stopK * L.atr, stop = entry - d * risk, tp = entry + d * tpK * L.atr;
        let exit = null, out = null, j = i + 1;
        for (; j < n && j <= i + maxBars; j++) {
          const c = candles[j];
          if (d === 1 ? c.l <= stop : c.h >= stop) { exit = stop; out = 'stop'; break; }
          if (d === 1 ? c.h >= tp : c.l <= tp) { exit = tp; out = 'tp'; break; }
        }
        if (out === null) {
          if (i + maxBars > n - 1) { skippedOpen = true; break; }
          j = i + maxBars; exit = candles[j].c; out = 'time';
        }
        const R = ((exit - entry) * d - fee * 2 * entry) / risk;
        trades.push({ i, entry, exit, out, R, bars: j - i });
        i = j + 1;
      } else i += 1;
    }
  }
  const cnt = trades.length, sum = trades.reduce((s, t) => s + t.R, 0), wins = trades.filter((t) => t.R > 0).length;
  let peak = 0, run = 0, dd = 0;
  trades.forEach((t) => { run += t.R; peak = Math.max(peak, run); dd = Math.max(dd, peak - run); });
  return {
    n: cnt, wins, winRate: cnt ? wins / cnt : NaN, avgR: cnt ? sum / cnt : NaN, sumR: sum, maxDrawdownR: dd,
    tp: trades.filter((t) => t.out === 'tp').length, stop: trades.filter((t) => t.out === 'stop').length, time: trades.filter((t) => t.out === 'time').length,
    avgBars: cnt ? trades.reduce((s, t) => s + t.bars, 0) / cnt : NaN, skippedOpen, trades,
    window: { from: n > need ? need : null, to: n - 1, bars: n }, params: { stopK, tpK, maxBars, fee },
    small: cnt < 10,
  };
}
