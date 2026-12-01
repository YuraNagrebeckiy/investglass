// Чистая логика слоя «точка входа на графике»: из плана сделки в окне актива и открытых записей журнала
// строит линии цены и маркеры. Ничего не знает о библиотеке графиков, поэтому легко проверяется.
const num = (s) => parseFloat(String(s ?? '').replace(/\s/g, '').replace(',', '.'));

export function readPlan(root = document) {
  const ks = [...root.querySelectorAll('#shPlan .k')];
  const get = (re) => { const k = ks.find((x) => re.test(((x.querySelector('small') || {}).textContent) || '')); return k ? num((k.querySelector('b') || {}).textContent) : NaN; };
  const e = get(/^Вход/), s = get(/^Стоп/), t = get(/^Тейк/);
  const db = root.querySelector('#shDir .on'), dir = db && db.dataset.d === 'short' ? 'short' : 'long';
  const v = root.querySelector('#shLights .verdict'), verdict = v ? (/green/.test(v.className) ? 'green' : /red/.test(v.className) ? 'red' : 'yellow') : 'yellow';
  return e > 0 && s > 0 && t > 0 ? { e, s, t, dir, verdict } : null;
}

export function openPositions(journal, key) {
  return (journal || []).filter((r) => r && r.status === 'open' && r.symbol === key.id && r.market === key.market && r.price > 0);
}

const nf = (x) => (Math.abs(x) >= 100 ? x.toFixed(2) : Math.abs(x) >= 1 ? x.toFixed(3) : x.toPrecision(4)).replace('.', ',');
const VTXT = { green: 'Вход по сигналу', yellow: 'Вход? ждать', red: 'Вход? сигнала нет' };

// candles: [{t,o,h,l,c}] в секундах; col: цвета; hasZone(цена): есть ли уже нарисованная зона позиции на этой цене.
export function buildEntry({ plan, positions, candles, col, hasZone = () => false, showPlan = true }) {
  const lines = [], markers = [];
  const last = candles.length ? candles[candles.length - 1] : null;
  if (!last) return { lines, markers };
  if (showPlan && plan) {
    const vcol = { green: col.ok, yellow: col.warn, red: col.bad }[plan.verdict];
    lines.push({ price: plan.e, color: col.info, lineWidth: 1, lineStyle: 2, title: 'План: вход' });
    lines.push({ price: plan.s, color: col.bad, lineWidth: 1, lineStyle: 2, title: 'План: стоп' });
    lines.push({ price: plan.t, color: col.ok, lineWidth: 1, lineStyle: 2, title: 'План: тейк' });
    markers.push({ time: last.t, position: plan.dir === 'long' ? 'belowBar' : 'aboveBar', color: vcol, shape: plan.dir === 'long' ? 'arrowUp' : 'arrowDown', text: VTXT[plan.verdict] });
  }
  for (const r of positions || []) {
    const d = r.dir === 'short' ? -1 : 1, pct = d * (last.c / r.price - 1) * 100, money = r.qty > 0 ? d * (last.c - r.price) * r.qty : null;
    const sign = pct >= 0 ? '+' : '−', tail = money == null ? '' : ` (${money >= 0 ? '+' : '−'}${nf(Math.abs(money))})`;
    lines.push({ price: r.price, color: pct >= 0 ? col.ok : col.bad, lineWidth: 2, lineStyle: 0, title: `Вход ${d > 0 ? 'Long' : 'Short'} · ${sign}${Math.abs(pct).toFixed(2)}%${tail}` });
    if (!hasZone(r.price)) {
      if (r.stop > 0) lines.push({ price: +r.stop, color: col.bad, lineWidth: 1, lineStyle: 2, title: 'Стоп позиции' });
      if (r.tp > 0) lines.push({ price: +r.tp, color: col.ok, lineWidth: 1, lineStyle: 2, title: 'Тейк позиции' });
    }
    const ts = Math.floor(r.id / 1000);
    let m = null;
    for (const c of candles) { if (c.t <= ts) m = c; else break; }
    if (m) markers.push({ time: m.t, position: d > 0 ? 'belowBar' : 'aboveBar', color: col.info, shape: d > 0 ? 'arrowUp' : 'arrowDown', text: `Вход ${d > 0 ? 'Long' : 'Short'} ${nf(r.price)}` });
  }
  markers.sort((a, b) => a.time - b.time);
  return { lines, markers };
}
