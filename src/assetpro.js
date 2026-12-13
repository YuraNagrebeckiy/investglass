// Расширенный разбор актива во вкладке «Анализ»: в окне актива под графиком появляются
// 1) график со всеми индикаторами (EMA 20, 50, 200, объём, RSI, MACD, ATR, светофор по каждой свече, свинги, BOS и CHoCH, order block, FVG, уровни и план сделки);
// 2) разбор «по какому принципу отбор»: что показал каждый индикатор на каждом таймфрейме и как из этого сложился итоговый цвет;
// 3) сценарии «если, то» по структуре и уровням (это условия подтверждения и отмены идеи, а не прогноз);
// 4) проверка на истории: как вёл себя тот же сигнал «все три зелёные» на этом активе раньше.
// Над таблицей добавляется пояснение, как отбираются строки. Данные берутся теми же функциями и тем же набором таймфреймов, что и светофор окна.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { evaluate, PRESETS, HORIZONS } from './engine/signal.js';
import { ema, macd, rsi, atr } from './engine/indicators.js';
import { ideaChart } from './engine/ideachart.js';
import { layersFor } from './engine/layers.js';
import { levelsFrom } from './engine/sr.js';
import { viewOf, emaOverlay, paneSvg } from './engine/procharts.js';
import { backtest } from './engine/backtest.js';
import { lightNote, lightName } from './learndata.js';
import { esc } from './util/esc.js';

const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);
const fin = Number.isFinite;
const nf = (x, d = 2) => (fin(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (fin(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
const TF_NAME = { '5m': '5 минут', '15m': '15 минут', '30m': '30 минут', '1h': '1 час', '4h': '4 часа', '1d': '1 день', '1w': '1 неделя' };
const TFS = { crypto: ['1h', '4h', '1d'], stocks: ['1h', '1d', '1w'] };
const DOT = { green: '#2ea043', yellow: '#d29922', red: '#f85149' };
const KEY = 'ig_pro_layers';
const DEF = { entry: true, stop: true, tp: true, sr: true, ema: true, swings: true, bos: true, ob: true, fvg: true, vol: true, rsi: true, macd: true, atr: true, lights: true };
const NAMES = [['entry', 'Вход'], ['stop', 'Стоп'], ['tp', 'Тейк'], ['sr', 'Уровни П и С'], ['ema', 'EMA 20/50/200'], ['swings', 'Свинги'], ['bos', 'BOS и CHoCH'], ['ob', 'Order block'], ['fvg', 'FVG'], ['vol', 'Объём'], ['rsi', 'RSI'], ['macd', 'MACD'], ['atr', 'ATR'], ['lights', 'Светофор по свечам']];
const getOn = () => { try { return { ...DEF, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch { return { ...DEF }; } };
const saveOn = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* нет места */ } };
const clean = (arr) => (arr || []).filter((c) => c && [c.o, c.h, c.l, c.c].every(fin));
const fmtX = (tf) => (c) => { const d = new Date(c.t > 1e12 ? c.t : c.t * 1000); return /^(1d|1w)/.test(String(tf)) ? d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' }) : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };

const css = typeof document !== 'undefined' ? document.createElement('style') : null;
if (css) css.textContent = '.ap{margin:10px 0}.ap details{margin:8px 0;padding:6px 8px;border-radius:12px;background:rgba(120,140,170,.1)}.ap summary{cursor:pointer}.ap .apLg{display:flex;flex-wrap:wrap;gap:4px 12px;margin:6px 0}.ap .apLg label{display:inline-flex;gap:4px;align-items:center;font-size:12px}.ap .apTabs,.ap .apCtl{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}.ap .apTabs button.on{font-weight:700;outline:2px solid currentColor}.ap .apView{touch-action:pan-y;cursor:grab;user-select:none}.ap .apView svg+svg{margin-top:2px}.ap table{width:100%;font-size:12px}.ap td,.ap th{padding:3px 5px;vertical-align:top;text-align:left}.ap .dt{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px;vertical-align:middle}.ap li{margin:3px 0}';
if (css) document.head.appendChild(css);

let pending = null;
if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
  const tr = e.target && e.target.closest ? e.target.closest('#scanTbl tr[data-id]') : null;
  if (!tr || e.target.closest('[data-fav]')) return;
  const on = document.querySelector('#mkt .on'), d = (on && on.dataset) || {};
  pending = { id: tr.dataset.id, name: tr.children[1] ? tr.children[1].textContent.trim() : tr.dataset.id, market: d.m === 'stocks' ? 'stocks' : 'crypto', kind: d.kind || '' };
}, true);

const presetNow = (market) => ({ ...PRESETS[market === 'crypto' ? 'crypto' : 'stocks'], rsiMode: ($('mode') && $('mode').value) || 'trend' });
const dirNow = () => { const b = document.querySelector('#shDir .on'); return b && b.dataset.d === 'short' ? 'short' : 'long'; };
const tfNow = () => { const b = document.querySelector('#shTf .on'); return b ? b.dataset.t : null; };
function planNow() {
  const o = {};
  document.querySelectorAll('#shPlan .k').forEach((k) => { const l = k.querySelector('small'), b = k.querySelector('b'); if (l && b) o[l.textContent.trim()] = parseFloat(b.textContent.replace(/\s/g, '').replace(',', '.')); });
  return { entry: o['Вход'], stop: o['Стоп'], tp: o['Тейк'] };
}
const inputNum = (id, d) => { const e = $(id), v = e ? parseFloat(e.value) : NaN; return v > 0 ? v : d; };

// ---------- Принцип отбора ----------
const RULES = {
  trend: [['EMA (тренд)', 'Для Long: зелёный, если цена выше EMA 20, EMA 20 выше EMA 50, а EMA 50 не ниже EMA 200. Жёлтый: цена выше EMA 50, но линии не выстроены (или нет данных для EMA 200). Красный: цена ниже EMA 50. Для Short зеркально.'], ['MACD (импульс)', 'Зелёный: гистограмма по направлению сделки и растёт. Жёлтый: по направлению, но затухает. Красный: гистограмма против сделки.'], ['RSI (перегрев)', 'Для Long: зелёный 45–65. Жёлтый 40–45 или 65 до порога перегрева (акции 70, крипта 75). Красный: ниже 40 или выше порога. Для Short значение зеркалится (100 минус RSI).']],
  reversion: [['EMA (отклонение)', 'Зелёный, когда цена ушла от EMA 50 против направления сделки на 1,5 ATR и больше (растянута), жёлтый от 0,5 ATR, иначе красный.'], ['MACD (разворот импульса)', 'Зелёный, когда гистограмма меняется в пользу сделки, красный, когда продолжает идти против.'], ['RSI (экстремум)', 'Для Long зелёный при RSI до 35 (перепроданность), жёлтый до 45, иначе красный. Для Short зеркально.']],
};
const W15 = (tf) => { const r = HORIZONS.mid.find(([t]) => t === tf); return r ? r[1] : null; };

export function principleHtml(byTf, dir, preset) {
  const ev = evaluate(byTf, dir, 'mid', preset), rows = [], d = dir === 'short' ? -1 : 1, mode = preset.rsiMode === 'reversion' ? 'reversion' : 'trend';
  if (!ev.detail || !Object.keys(ev.detail).length) return `<p class="hint">Не хватает свечей для оценки: ${esc(ev.reason || 'нет данных')}.</p>`;
  const dot = (l) => `<i class="dt" style="background:${DOT[l] || '#888'}"></i>`;
  for (const [tf, L] of Object.entries(ev.detail)) {
    const cs = clean(byTf[tf]), c = cs.map((x) => x.c), e1 = ema(c, preset.emaSet[0]), e2 = ema(c, preset.emaSet[1]), e3 = ema(c, preset.emaSet[2]), M = macd(c), n = c.length - 1;
    const e3t = fin(e3[n]) ? px(e3[n]) : 'мало истории';
    rows.push(`<tr><td><b>${esc(TF_NAME[tf] || tf)}</b><br><small>вес ${nf(W15(tf))}</small></td><td>${dot(L.ema)}${lightName(L.ema)}<br><small>цена ${px(L.price)}, EMA 20 ${px(e1[n])}, EMA 50 ${px(e2[n])}, EMA 200 ${e3t}</small></td><td>${dot(L.macd)}${lightName(L.macd)}<br><small>гистограмма ${px(M.hist[n])}, раньше ${px(M.hist[n - 1])}</small></td><td>${dot(L.rsi)}${lightName(L.rsi)}<br><small>RSI ${nf(L.rsiValue, 0)}${d === -1 ? ` (для Short считается ${nf(100 - L.rsiValue, 0)})` : ''}</small></td><td>${nf((L.atr / L.price) * 100, 2)} %</td><td>${fin(L.volRatio) ? '×' + nf(L.volRatio, 2) : '—'}</td></tr>`);
  }
  const tfs = Object.keys(ev.detail), ws = tfs.map((t) => W15(t)), wsum = ws.reduce((s, x) => s + x, 0), V = { green: 1, yellow: 0, red: -1 };
  const agg = ['ema', 'macd', 'rsi'].map((k) => {
    const parts = tfs.map((t, i) => `${V[ev.detail[t][k]] >= 0 ? '+' : '−'}${Math.abs(V[ev.detail[t][k]])}×${nf(ws[i])}`).join(' ');
    const s = tfs.reduce((a, t, i) => a + V[ev.detail[t][k]] * ws[i], 0) / wsum, name = { ema: 'EMA', macd: 'MACD', rsi: 'RSI' }[k];
    return `<li>${dot(ev.indicators[k])}<b>${name}</b>: (${parts}) ÷ ${nf(wsum)} = ${s >= 0 ? '+' : '−'}${nf(Math.abs(s))} → ${lightName(ev.indicators[k])} (зелёный от +0,5, красный от −0,25 и ниже, иначе жёлтый)</li>`;
  }).join('');
  const last = tfs[tfs.length - 1], L = ev.detail[last];
  const why = ['ema', 'macd', 'rsi'].filter((k) => ev.indicators[k] !== 'green').map((k) => `<li><b>${{ ema: 'Тренд', macd: 'Импульс', rsi: 'RSI' }[k]}</b> (${esc(TF_NAME[last] || last)}): ${esc(lightNote(k, L[k], L.rsiValue, dir))}</li>`).join('');
  const overall = { green: 'Итог зелёный: все три индикатора зелёные, это «Вход».', yellow: 'Итог жёлтый: красных нет, но не все зелёные, это «Ждать».', red: 'Итог красный: хотя бы один индикатор красный, это «Нет».' }[ev.overall];
  const skipped = Object.keys(byTf).filter((t) => !ev.detail[t]);
  return `<div class="scroll"><table><tr><th>Таймфрейм</th><th>Тренд (EMA)</th><th>Импульс (MACD)</th><th>RSI</th><th>ATR</th><th>Объём</th></tr>${rows.join('')}</table></div>
  <p><b>Как таймфреймы складываются в один цвет.</b> Каждый таймфрейм даёт индикатору +1 (зелёный), 0 (жёлтый) или −1 (красный). Эти числа умножаются на вес таймфрейма (старший весит больше) и усредняются:</p><ul>${agg}</ul>
  <p><b>${esc(overall)}</b> Согласие индикаторов (место в рейтинге после цвета): ${nf(ev.consensus * 100, 0)} %.</p>${why && mode === 'trend' ? '<p><b>Что мешает зелёному:</b></p><ul>' + why + '</ul>' : ''}
  <details><summary><b>Правила цвета (${mode === 'trend' ? 'подход «по тренду»' : 'подход «от перекупленности и перепроданности»'})</b></summary><ul>${RULES[mode].map(([n, t]) => `<li><b>${esc(n)}.</b> ${esc(t)}</li>`).join('')}</ul></details>
  <p class="hint">${skipped.length ? 'Таймфреймы ' + esc(skipped.map((t) => TF_NAME[t] || t).join(', ')) + ' показаны на графике, но в светофор этого окна не входят. ' : ''}ATR и объём на цвет не влияют: ATR задаёт стоп и тейк, а проверка объёма (не ниже 0,5 от среднего) применяется в «Общем анализе». Ниже блок «Светофор по каждой свече» показывает, когда правило было зелёным раньше.</p>`;
}

// ---------- Сценарии ----------
export function scenarioHtml(cs, dir, plan, tf) {
  const n = cs.length;
  if (n < 40) return '<p class="hint">Для сценариев нужно хотя бы 40 свечей.</p>';
  const L = layersFor(cs), price = cs[n - 1].c, d = dir === 'short' ? -1 : 1, long = d === 1, conf = L.swings.filter((s) => s.conf <= n - 1);
  const lastH = [...conf].reverse().find((s) => s.type === 'H'), lastL = [...conf].reverse().find((s) => s.type === 'L'), ev = L.events[L.events.length - 1];
  let sr = { supports: [], resistances: [] }; try { sr = levelsFrom(cs) || sr; } catch { /* без уровней */ }
  const above = (sr.resistances || []).map((x) => x.p).filter((p) => p > price).sort((a, b) => a - b)[0], below = (sr.supports || []).map((x) => x.p).filter((p) => p < price).sort((a, b) => b - a)[0];
  const near = (zs) => zs.filter((z) => z.dir === d && (long ? z.hi <= price * 1.002 : z.lo >= price * 0.998)).sort((a, b) => (long ? b.hi - a.hi : a.lo - b.lo))[0];
  const ob = near(L.obs), fv = near(L.fvgs), name = TF_NAME[tf] || tf, out = [];
  const trendTxt = L.trend === 1 ? 'вверх' : L.trend === -1 ? 'вниз' : 'не определён';
  out.push(`<li><b>Где сейчас рынок (${esc(name)}).</b> Структура: тренд ${trendTxt}${ev ? `, последний пробой: ${ev.type === 'CHOCH' ? 'CHoCH' : 'BOS'} ${ev.dir === 1 ? 'вверх' : 'вниз'} ${n - 1 - ev.i} св. назад на уровне ${px(ev.level)}` : ', подтверждённых пробоев пока нет'}.${(L.trend === d) ? ' Структура на стороне сделки.' : ' Структура не на стороне сделки: идее нужно подтверждение.'}</li>`);
  const brk = long ? lastH : lastL;
  if (brk) out.push(`<li><b>Подтверждение.</b> ${(long ? price > brk.price : price < brk.price) ? `Цена уже ${long ? 'выше' : 'ниже'} последнего свинга (${px(brk.price)}): продолжение движения подтверждено структурой.` : `Закрытие свечи ${long ? 'выше' : 'ниже'} ${px(brk.price)} (последний подтверждённый свинг) стало бы пробоем структуры ${long ? 'вверх' : 'вниз'}: это довод за продолжение.`}</li>`);
  const tgt = long ? above : below;
  if (fin(tgt)) out.push(`<li><b>Ближайший ориентир по уровням.</b> ${long ? 'Сопротивление' : 'Поддержка'} около ${px(tgt)}${fin(plan.tp) ? `; тейк плана ${px(plan.tp)}` : ''}. Если тейк стоит за этим уровнем, цена может задержаться или развернуться на нём: часть позиции можно закрыть раньше.</li>`);
  const zone = ob || fv;
  if (zone) out.push(`<li><b>Вход на откате.</b> Ближайшая ${ob ? 'зона order block' : 'зона FVG'} ${long ? '▲' : '▼'}: ${px(zone.lo)}–${px(zone.hi)} (${zone.state === 'fresh' || zone.state === 'open' ? 'цена в неё ещё не возвращалась' : 'цену там уже проверяли'}). Если цена вернётся в зону и удержится, вход там обычно дешевле входа сейчас, а стоп ставят за границу зоны.</li>`);
  const inval = long ? lastL : lastH;
  if (inval) out.push(`<li><b>Отмена идеи.</b> Закрытие ${long ? 'ниже' : 'выше'} ${px(inval.price)} (последний подтверждённый свинг ${long ? 'вниз' : 'вверх'}) ломает структуру: идея ${long ? 'Long' : 'Short'} больше не подтверждена${fin(plan.stop) ? `; стоп плана ${px(plan.stop)}` : ''}.</li>`);
  return `<ul>${out.join('')}</ul><p class="hint">Это условия «если, то» по прошлым ценам, а не прогноз. Рынок может пойти иначе, поэтому стоп нужен всегда. Свинги, пробои и зоны посчитаны по закрытым свечам.</p>`;
}

// ---------- История сигнала ----------
export function historyHtml(cs, dir, preset, tf) {
  const stopK = inputNum('pStop', 2), tpK = inputNum('pTp', 3), fee = 0.001, maxBars = 30;
  const r = backtest(cs, dir, preset, { stopK, tpK, maxBars, fee }), side = dir === 'short' ? 'Short' : 'Long', name = TF_NAME[tf] || tf, p = (x) => nf(x * 100, 0) + ' %', R = (x) => (x >= 0 ? '+' : '−') + nf(Math.abs(x), 2) + ' R';
  if (r.window.from === null) return '<p class="hint">Свечей мало для проверки на истории.</p>';
  if (!r.n) return `<p>За ${r.window.bars} свечей (${esc(name)}) сигналов «все три светофора зелёные» для ${side} не было, поэтому проверить правило на этом активе нельзя.</p><p class="hint">Это нормально: правило строгое.</p>`;
  const verdict = r.small ? 'Сделок меньше 10: выборка слишком мала, выводов делать нельзя.' : r.avgR > 0.15 ? 'На этой выборке правило давало плюс. Это прошлое: оно не обещает того же в будущем.' : r.avgR > -0.05 ? 'На этой выборке правило давало примерно ноль после комиссий: преимущества не видно.' : 'На этой выборке правило проигрывало: относитесь к сигналу осторожнее.';
  return `<p>За ${r.window.bars} свечей (${esc(name)}) было <b>${r.n}</b> сигналов «все три светофора зелёные» (${side}) со стопом ${nf(stopK)}×ATR и тейком ${nf(tpK)}×ATR. До тейка дошли ${r.tp}, стоп сработал ${r.stop}, ${r.time} закрыты по времени (до ${maxBars} свечей).</p>
  <div class="kpis"><div class="k"><small>Доля прибыльных</small><b>${p(r.winRate)}</b></div><div class="k"><small>Средний результат на сделку</small><b>${R(r.avgR)}</b></div><div class="k"><small>Сумма</small><b>${R(r.sumR)}</b></div><div class="k"><small>Худшая просадка</small><b>${nf(r.maxDrawdownR, 1)} R</b></div></div>
  <p><b>${esc(verdict)}</b></p><p class="hint">R это размер стопа: «−1 R» значит потерю у стопа. Комиссия 0,1 % за вход и 0,1 % за выход учтена. Если за одну свечу задеты и стоп, и тейк, считается стоп. Правило применено к свечам этого же графика, подбора параметров под историю не было.</p>`;
}

// ---------- Окно актива ----------
async function loadAll(p) {
  const fn = p.market === 'crypto' ? (tf) => okx.candles(p.id, tf) : (tf) => moex.candles(p.id, tf), res = {};
  await Promise.all(TFS[p.market].map(async (tf) => { try { const a = clean(await fn(tf)); if (a.length >= 10) res[tf] = a; } catch { /* таймфрейм недоступен */ } }));
  return res;
}

function build(box, p, byTf) {
  const tfs = TFS[p.market].filter((t) => byTf[t]);
  if (!tfs.length) { box.innerHTML = '<p class="hint">Не удалось загрузить свечи для расширенного разбора.</p>'; return; }
  const st = { tf: tfs.includes(tfNow()) ? tfNow() : tfs[tfs.length > 1 ? 1 : 0], show: 90, off: 0, dir: dirNow(), sig: '', drag: false, on: getOn() }, preset = presetNow(p.market);
  const cache = {};
  box.innerHTML = `<details open><summary><b>Все индикаторы на графике</b> <small class="hint">свечи загружены при открытии окна</small></summary>
    <div class="apTabs">${tfs.map((t) => `<button type="button" class="mini" data-tf="${t}">${esc(TF_NAME[t] || t)}</button>`).join('')}</div>
    <div class="apLg">${NAMES.map(([k, n]) => `<label><input type="checkbox" data-ly="${k}"${st.on[k] ? ' checked' : ''}> ${esc(n)}</label>`).join('')}</div>
    <div class="apView"></div>
    <div class="apCtl"><button type="button" class="mini" data-act="back">← назад</button><button type="button" class="mini" data-act="fwd">вперёд →</button><button type="button" class="mini" data-act="zin">+ крупнее</button><button type="button" class="mini" data-act="zout">− мельче</button><button type="button" class="mini" data-act="now">к последней свече</button></div>
    <p class="hint">График листается пальцем или мышью, масштаб меняется кнопками, колесом или щипком. Свечи показывают прошлое. Синяя EMA 20, оранжевая EMA 50, фиолетовая EMA 200. Серые треугольники свинги, пунктир BOS и CHoCH, бирюзовая зона order block, янтарная FVG, П и С уровни поддержки и сопротивления. Нижние панели выровнены по свечам: объём, RSI, MACD, ATR и светофор по каждой свече (когда EMA, MACD и RSI были зелёными, цвет «Итог» зелёный: так отбираются активы). Стоп и тейк такие же, как в плане сделки ниже. Галочки сохраняются.</p></details>
  <details open><summary><b>По какому принципу отбор: разбор индикаторов</b></summary><div class="apWhy"></div></details>
  <details open><summary><b>Что может произойти дальше: сценарии «если, то»</b></summary><div class="apSc"></div></details>
  <details><summary><b>Как такой сигнал вёл себя раньше на этом активе</b></summary><div class="apHist"><p class="hint">Открыто: считаю…</p></div></details>`;
  const view = box.querySelector('.apView'), plan = () => planNow();
  const drawChart = () => {
    const cs = byTf[st.tf]; if (!cs) return;
    const v = viewOf(cs.length, st.show, st.off), P = plan(), lay = { entry: st.on.entry, stop: st.on.stop, tp: st.on.tp, sr: st.on.sr, ema: false, swings: st.on.swings, bos: st.on.bos, ob: st.on.ob, fvg: st.on.fvg };
    cache[st.tf] = cache[st.tf] || levelsFrom(cs);
    st.show = v.show; st.off = v.offset;
    let main = ideaChart({ candles: cs, dir: st.dir, entry: P.entry, stop: P.stop, tp: P.tp, sr: cache[st.tf], show: v.show, offset: v.offset, ema: [], layers: lay, xlabel: fmtX(st.tf), title: 'Расширенный график ' + (p.name || p.id) + ', ' + (TF_NAME[st.tf] || st.tf) });
    if (st.on.ema) main = emaOverlay(main, cs, v);
    const panes = ['vol', 'rsi', 'macd', 'atr', 'lights'].filter((k) => st.on[k]).map((k) => paneSvg(k, cs, v, { dir: st.dir, over: preset.rsiOver })).join('');
    view.innerHTML = main + panes;
    box.querySelectorAll('[data-tf]').forEach((b) => b.classList.toggle('on', b.dataset.tf === st.tf));
  };
  const drawText = () => {
    const P = plan(), cs = byTf[st.tf];
    box.querySelector('.apWhy').innerHTML = principleHtml(byTf, st.dir, preset);
    box.querySelector('.apSc').innerHTML = scenarioHtml(cs, st.dir, P, st.tf);
    const h = box.querySelector('.apHist'); h.innerHTML = '<p class="hint">Считаю…</p>';
    setTimeout(() => { if (box.isConnected) h.innerHTML = historyHtml(cs, st.dir, preset, st.tf); }, 30);
  };
  const sigNow = () => [dirNow(), inputNum('pStop', 2), inputNum('pTp', 3), $('mode') && $('mode').value].join('|');
  st.sig = sigNow();
  box.addEventListener('click', (e) => {
    const t = e.target.closest ? e.target.closest('button') : null; if (!t) return;
    if (t.dataset.tf) { st.tf = t.dataset.tf; st.off = 0; drawChart(); drawText(); return; }
    const a = t.dataset.act; if (!a) return;
    if (a === 'back') st.off += st.show * 0.3; else if (a === 'fwd') st.off -= st.show * 0.3; else if (a === 'zin') st.show = Math.round(st.show / 1.4); else if (a === 'zout') st.show = Math.round(st.show * 1.4); else st.off = 0;
    drawChart();
  });
  box.addEventListener('change', (e) => { const k = e.target && e.target.dataset && e.target.dataset.ly; if (!k) return; st.on[k] = !!e.target.checked; saveOn(st.on); drawChart(); });
  const ptrs = new Map(); let pinch = 0; const dist = () => { const a = [...ptrs.values()]; return a.length > 1 ? Math.abs(a[0] - a[1]) : 0; };
  const slot = () => (view.clientWidth || 600) * (720 - 86) / 720 / (st.show + (Math.round(st.off) === 0 ? 26 : 0));
  view.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, e.clientX); st.drag = true; try { view.setPointerCapture(e.pointerId); } catch { /* не поддерживается */ } pinch = dist(); });
  view.addEventListener('pointermove', (e) => { if (!ptrs.has(e.pointerId)) return; const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, e.clientX); if (ptrs.size === 1) st.off += (e.clientX - prev) / slot(); else { const d = dist(); if (pinch > 0 && d > 0) st.show = Math.round(st.show * (pinch / d)); pinch = d; } drawChart(); });
  const up = (e) => { ptrs.delete(e.pointerId); pinch = dist(); if (!ptrs.size) st.drag = false; };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  view.addEventListener('wheel', (e) => { e.preventDefault(); if (e.shiftKey) st.off += (e.deltaY > 0 ? -1 : 1) * st.show * 0.1; else st.show = Math.round(st.show * (e.deltaY > 0 ? 1.15 : 1 / 1.15)); drawChart(); }, { passive: false });
  let lastPlan = '';
  const timer = setInterval(() => {
    if (!box.isConnected) { clearInterval(timer); return; }
    if (st.drag) return;
    const s = sigNow(), d = dirNow();
    if (s !== st.sig) { st.sig = s; st.dir = d; drawChart(); drawText(); lastPlan = ''; return; }
    const P = plan(), pl = [P.entry, P.stop, P.tp].join('|');
    if (pl !== lastPlan) { lastPlan = pl; drawChart(); }
  }, 2500);
  drawChart(); drawText();
}

function mount() {
  const lights = $('shLights');
  if (!lights || $('assetPro') || !pending) return;
  const p = pending, box = document.createElement('div');
  box.id = 'assetPro'; box.className = 'ap'; box.innerHTML = '<p class="hint">Загружаю свечи для расширенного разбора…</p>';
  lights.parentNode.insertBefore(box, lights);
  loadAll(p).then((byTf) => { if (box.isConnected) build(box, p, byTf); }).catch((e) => { if (box.isConnected) box.innerHTML = '<p class="hint">Расширенный разбор не загрузился: ' + esc(e.message) + '</p>'; });
}

// ---------- Пояснение к таблице ----------
export function howHtml() {
  const on = document.querySelector('#mkt .on'), d = (on && on.dataset) || {}, crypto = d.m !== 'stocks', rev = ($('mode') && $('mode').value) === 'reversion';
  const tfs = crypto ? '4 часа (вес 1,5) и 1 день (вес 2)' : '1 день (вес 2)', rsiOver = crypto ? 75 : 70;
  const rules = rev ? 'Подход «от перекупленности и перепроданности»: ищется растянутая цена, которая может вернуться к среднему.' : `Подход «по тренду»: EMA 20/50/200 показывают направление, MACD растущий импульс, RSI (зелёный 45–65, перегрев выше ${rsiOver}) отсекает уже разогнанный рынок.`;
  return `<details id="scanHow" open style="margin:8px 0"><summary><b>Как отбираются строки таблицы</b></summary><ul>
  <li><b>Что проверяется.</b> Для каждого актива считаются три индикатора на таймфреймах: ${tfs}. ${rules}</li>
  <li><b>Цвет.</b> Зелёный «вход»: все три индикатора зелёные. Красный «нет»: хотя бы один красный. Остальное «ждать».</li>
  <li><b>Порядок строк.</b> Сначала «вход», потом «ждать», потом «нет»; внутри группы выше те, где индикаторы согласнее. В «Long» и «Short» показаны только 30 лучших, поэтому строк меньше, чем активов; вкладка «Все» показывает всё, «Избранное» только отмеченные ★.</li>
  <li><b>Разбор актива.</b> Нажмите на строку: откроется график со всеми индикаторами, таблица «по какому принципу отбор» с числами по каждому таймфрейму, сценарии «если, то» и проверка на истории.</li></ul>
  <p class="hint">Таблица это быстрый отбор по индикаторам. Она не прогнозирует цену и не гарантирует прибыль.</p></details>`;
}
function mountHow() {
  const v = $('view');
  if (!v) return;
  let h = $('scanHow');
  if (!h) { v.insertAdjacentHTML('afterend', howHtml()); return; }
  if (h.dataset.sig !== ((document.querySelector('#mkt .on') || {}).textContent || '') + ($('mode') ? $('mode').value : '')) { const open = h.open; h.outerHTML = howHtml(); const n = $('scanHow'); if (n) n.open = open; }
}
function stamp() { const h = $('scanHow'); if (h) h.dataset.sig = ((document.querySelector('#mkt .on') || {}).textContent || '') + ($('mode') ? $('mode').value : ''); }

let queued = false;
const tick = () => { queued = false; mount(); mountHow(); stamp(); };
if (typeof document !== 'undefined') {
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(tick); } }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  document.addEventListener('change', (e) => { if (e.target && e.target.id === 'mode') tick(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick); else tick();
}
