// Точка входа на графике: линии «Вход», «Стоп», «Тейк» из плана сделки, стрелка входа и отметки ваших сделок из журнала.
// Модуль не меняет код графика: он оборачивает библиотеку при загрузке и рисует поверх уже созданной свечной серии.
let CH = null, raw, wrapped;

function wrap(LW) {
  const create = (...args) => {
    const chart = LW.createChart(...args), add = chart.addCandlestickSeries.bind(chart);
    chart.addCandlestickSeries = (...o) => {
      const s = add(...o), sd = s.setData.bind(s), su = s.update.bind(s), st = { chart, s, data: [], lines: [], sig: '' };
      s.setData = (d) => { st.data = d.slice(); st.sig = ''; return sd(d); };
      s.update = (c) => { const l = st.data[st.data.length - 1]; if (l && l.time === c.time) st.data[st.data.length - 1] = c; else st.data.push(c); return su(c); };
      CH = st;
      return s;
    };
    return chart;
  };
  // Копия, а не Proxy: у библиотеки свойства только для чтения и неизменяемые, Proxy с другим значением для них запрещён и ломал график.
  return { ...LW, createChart: create };
}
// Библиотека присваивает window.LightweightCharts до того, как заполнит объект, поэтому обёртка создаётся при первом обращении.
try {
  raw = window.LightweightCharts;
  delete window.LightweightCharts;
  Object.defineProperty(window, 'LightweightCharts', {
    configurable: true,
    get: () => { if (raw && typeof raw.createChart === 'function' && !wrapped) wrapped = wrap(raw); return wrapped || raw; },
    set: (v) => { raw = v; wrapped = null; },
  });
} catch { /* без отметок входа график работает как раньше */ }

const $ = (id) => document.getElementById(id);
function plan() {
  const tiles = [...document.querySelectorAll('#shPlan .k')];
  const v = (t) => { const k = tiles.find((x) => x.querySelector('small') && x.querySelector('small').textContent.trim() === t); return k ? parseFloat(k.querySelector('b').textContent) : NaN; };
  return { entry: v('Вход'), stop: v('Стоп'), tp: v('Тейк') };
}
function symbol() {
  const sh = $('sheet'), o = sh && sh.querySelector('a[href*="okx.com/trade-spot/"]');
  if (o) { const m = /trade-spot\/([^/?#]+)/.exec(o.href); return m ? m[1].toUpperCase() : null; }
  const s = sh && sh.querySelector('a[href*="issue.aspx?code="]');
  if (s) { try { return new URL(s.href).searchParams.get('code'); } catch { return null; } }
  return null;
}
const journal = () => { try { return JSON.parse(localStorage.getItem('ig_journal')) || []; } catch { return []; } };
const fx = (x) => (Number.isFinite(x) ? (Math.abs(x) >= 100 ? x.toFixed(2) : Math.abs(x) >= 1 ? x.toFixed(3) : x.toPrecision(4)) : '');

export function update() {
  const st = CH, sh = $('sheet');
  if (!st || !sh || sh.hidden || !$('shChart') || !st.data.length) return;
  const p = plan(), dirEl = document.querySelector('#shDir .on'), dir = dirEl ? dirEl.dataset.d : 'long', sym = symbol();
  const jr = sym ? journal().filter((r) => r.symbol === sym) : [], last = st.data[st.data.length - 1];
  const sig = [p.entry, p.stop, p.tp, dir, st.data.length, last.time, jr.length, jr.map((r) => r.status).join('')].join('|');
  if (sig === st.sig) return;
  st.sig = sig;
  st.lines.forEach((l) => { try { st.s.removePriceLine(l); } catch { /* уже убрана */ } });
  st.lines = [];
  const line = (price, color, title, style) => { if (Number.isFinite(price)) st.lines.push(st.s.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title })); };
  line(p.entry, '#2563eb', 'Вход', 0); line(p.stop, '#dc2626', 'Стоп', 2); line(p.tp, '#16a34a', 'Тейк', 2);
  const first = st.data[0].time;
  const at = (iso) => { const t = Date.parse(iso) / 1000; if (!(t >= first)) return null; let r = first; for (const x of st.data) { if (x.time <= t) r = x.time; else break; } return r; };
  const mk = [];
  if (Number.isFinite(p.entry)) mk.push({ time: last.time, position: dir === 'short' ? 'aboveBar' : 'belowBar', color: '#2563eb', shape: dir === 'short' ? 'arrowDown' : 'arrowUp', text: 'Вход ' + fx(p.entry) });
  for (const r of jr) {
    const t = at(r.ts);
    if (t != null) mk.push({ time: t, position: r.dir === 'short' ? 'aboveBar' : 'belowBar', color: '#f59e0b', shape: r.dir === 'short' ? 'arrowDown' : 'arrowUp', text: 'Мой вход ' + fx(+r.price) });
    if (r.status === 'open') line(+r.price, '#f59e0b', 'Мой вход', 1);
    else if (r.exitTs) { const te = at(r.exitTs); if (te != null) mk.push({ time: te, position: 'aboveBar', color: '#8b5cf6', shape: 'circle', text: 'Выход ' + fx(+r.exit) }); }
  }
  mk.sort((a, b) => a.time - b.time);
  try { st.s.setMarkers(mk); } catch { /* серия уже удалена */ }
}
setInterval(update, 1200);
