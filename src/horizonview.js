// Блок «Три горизонта» в окне актива («Анализ») и в карточке «Общего анализа»: краткосрочный, среднесрочный и долгосрочный результат ядра рядом, с причинами расхождений.
// Все числа берутся из результата аналитического ядра (engine/analyzer.js через feed.js): ничего не пересчитывается в интерфейсе.
// По нажатию на показатель открывается пояснение: что это, как считается, на каком таймфрейме, какое значение и что оно значит для этого актива.
import { feed, classFrom } from './feed.js';
import { TOPICS, lightName, lightNote } from './learndata.js';
import { esc } from './util/esc.js';

const fin = Number.isFinite;
const nf = (x, d = 2) => (fin(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (fin(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
export const VLAB = { STRONG_LONG: 'STRONG LONG', LONG: 'LONG', WAIT: 'WAIT', SHORT: 'SHORT', STRONG_SHORT: 'STRONG SHORT', NO_TRADE: 'NO TRADE' };
const VCOL = { STRONG_LONG: '#1a7f37', LONG: '#2ea043', WAIT: '#d29922', SHORT: '#f85149', STRONG_SHORT: '#cf222e', NO_TRADE: '#8b949e' };
const QLAB = { ok: 'достаточно', limited: 'ограничено', insufficient: 'недостаточно', unsupported: 'не поддерживается' };
const HZN = { short: 'Краткосрочно', mid: 'Среднесрочно', long: 'Долгосрочно' };
const ROLE = { primary: 'основной', confirm: 'подтверждение', entry: 'уточнение входа' };
const DOTC = { green: '#2ea043', yellow: '#d29922', red: '#f85149' };
const dot = (l) => (l ? `<i class="dot ${esc(l)}" style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${DOTC[l] || '#888'};margin-right:4px;vertical-align:middle"></i>` : '');
const usable = (r) => r && r.quality && r.quality.status !== 'insufficient' && r.quality.status !== 'unsupported' && r.spec;
const dirOf = (r) => r.dir || (r.scores && r.scores.short > r.scores.long ? 'short' : 'long');
const prim = (r) => (usable(r) ? r.tfs[r.spec.roles.primary] : null);

function trendOf(r) {
  const P = prim(r); if (!P) return '—';
  if (P.lights.long.ema === 'green') return 'Восходящий';
  if (P.lights.short.ema === 'green') return 'Нисходящий';
  return 'Неопределённый, линии не выстроены';
}
function volWord(v) { return !fin(v) ? 'нет данных' : v >= 1 ? 'подтверждает' : v >= 0.5 ? 'нейтрально' : 'слабый'; }

// Значения показателя на основном таймфрейме: { light, text, value } для ячейки таблицы и для пояснения.
function indicator(r, kind) {
  const P = prim(r); if (!P) return null;
  const d = dirOf(r), L = P.lights[d], v = P.values, spec = r.spec;
  if (kind === 'ema') return { light: L.ema, cell: lightName(L.ema), value: `цена ${px(v.price)}, ` + spec.ema.map((p) => `EMA ${p} ${fin(v.emas[p]) ? px(v.emas[p]) : 'нет данных'}`).join(', ') };
  if (kind === 'macd') return { light: L.macd, cell: lightName(L.macd), value: `гистограмма ${px(v.macdHist)}, на предыдущей свече ${px(v.macdPrev)}` };
  if (kind === 'rsi') return { light: L.rsi, cell: nf(v.rsi, 0), value: `RSI 14 = ${nf(v.rsi, 1)}${d === 'short' ? ` (для Short считается ${nf(100 - v.rsi, 1)})` : ''}` };
  if (kind === 'atr') return { light: null, cell: `${nf((v.atr / v.price) * 100, 2)} %`, value: `ATR 14 = ${px(v.atr)}, это ${nf((v.atr / v.price) * 100, 2)} % цены` };
  if (kind === 'volume') return { light: null, cell: fin(v.volRatio) ? `×${nf(v.volRatio, 2)}` : '—', value: fin(v.volRatio) ? `объём последней закрытой свечи ×${nf(v.volRatio, 2)} от среднего за 20 свечей` : 'объёма в данных нет' };
  return null;
}

const NAMES = { ema: 'EMA', macd: 'MACD', rsi: 'RSI', atr: 'ATR', volume: 'Объём' };
export function explainHtml(a, hz, kind) {
  const r = a.results[hz], I = indicator(r, kind), P = prim(r);
  if (!I || !TOPICS[kind]) return '';
  const T = TOPICS[kind], d = dirOf(r), side = d === 'short' ? 'Short' : 'Long', tf = r.spec.roles.primary;
  let meaning;
  if (kind === 'atr') meaning = `Обычный размах цены на ${tf} около ${nf((P.values.atr / P.values.price) * 100, 2)} % за свечу. Стоп плана ${r.spec.stopK}×ATR, тейк ${r.spec.tpK}×ATR${r.plan ? `: стоп ${px(r.plan.stop)}, тейк ${px(r.plan.tp)}` : ''}.`;
  else if (kind === 'volume') meaning = fin(P.values.volRatio) ? `Интерес к движению ${volWord(P.values.volRatio)}. Ниже 0,5 от среднего сигнал отменяется.` : 'Объёма в данных нет, проверка не применяется (так бывает у валют).';
  else meaning = lightNote(kind, I.light, P.values.rsi, d);
  const effect = I.light === 'green' ? `усиливает сигнал ${side}` : I.light === 'yellow' ? `не подтверждает ${side}, а только не мешает` : I.light === 'red' ? `ослабляет сигнал ${side}: красный индикатор не даёт входа` : 'влияет на размер стопа и на отмену сигнала, а не на направление';
  return `<div class="hzEx" style="margin:8px 0;padding:8px 10px;border-radius:12px;background:rgba(120,140,170,.12)"><b>${esc(T.title)}: ${esc(HZN[hz])}</b>
  <p><b>Что это.</b> ${esc(T.what)}</p><p><b>Как считается.</b> ${esc(T.read)}</p>
  <p><b>Таймфрейм.</b> ${esc(tf)} (${ROLE.primary}); подтверждение ${esc(r.spec.roles.confirm)}.</p>
  <p><b>Значение сейчас.</b> ${esc(I.value)}${I.light ? `, цвет: ${dot(I.light)}${esc(lightName(I.light))}` : ''}.</p>
  <p><b>Что это значит для актива.</b> ${esc(meaning)}</p><p><b>Влияние.</b> Показатель ${esc(effect)}.</p></div>`;
}

function verdictCell(r) { return `<b style="color:${VCOL[r.verdict] || '#888'}">${esc(VLAB[r.verdict] || r.verdict)}</b>`; }

export function hzHtml(a, st = { hz: 'mid', ex: null }) {
  const R = a.results, H = ['short', 'mid', 'long'];
  const cell = (hz, fn) => `<td>${fn(R[hz]) || '—'}</td>`;
  const ind = (kind) => (r) => { const I = indicator(r, kind); return I ? `<button type="button" class="mini" data-ex="${esc(R_hz(r))}:${kind}">${dot(I.light)}${esc(I.cell)}</button>` : null; };
  const R_hz = (r) => r.hz;
  const rows = [
    ['Направление', verdictCell],
    ['Сила сигнала', (r) => (usable(r) ? `${r.strength}/100` : null)],
    ['Качество данных', (r) => `<span title="${esc((r.quality.reasons || []).join('; '))}">${esc(QLAB[r.quality.status] || r.quality.status)}</span>`],
    ['Таймфреймы', (r) => (r.spec ? esc(`${r.spec.roles.primary} + ${r.spec.roles.confirm}, вход ${r.spec.roles.entry}`) : null)],
    ['Тренд', (r) => (usable(r) ? esc(trendOf(r)) : null)],
    ['EMA', ind('ema')], ['MACD', ind('macd')], ['RSI', ind('rsi')], ['ATR', ind('atr')], ['Объём', ind('volume')],
    ['Стоп / тейк', (r) => (usable(r) && r.plan ? `${px(r.plan.stop)} / ${px(r.plan.tp)}<br><small>прибыль к риску ${nf(r.plan.rrNet, 2)}</small>` : null)],
  ];
  const head = `<tr><th></th>${H.map((hz) => `<th><button type="button" class="mini${st.hz === hz ? ' on' : ''}" data-hz="${hz}">${HZN[hz]}</button></th>`).join('')}</tr>`;
  const body = rows.map(([n, fn]) => `<tr><td><b>${esc(n)}</b></td>${H.map((hz) => cell(hz, fn)).join('')}</tr>`).join('');
  const r = R[st.hz], P = prim(r);
  const tfRows = r.spec ? Object.entries(r.quality.tfs).map(([tf, q]) => {
    const t = r.tfs[tf], L = t ? t.lights[dirOf(r)] : null;
    return `<tr><td>${esc(tf)}</td><td>${ROLE[q.role]}</td><td>${q.bars}${q.derived ? `, построен из ${esc(q.derived)}` : ''}${q.dropped ? ', последняя свеча не закрыта и не учтена' : ''}</td><td>${L ? dot(L.ema) + dot(L.macd) + dot(L.rsi) : '—'}</td></tr>`;
  }).join('') : '';
  const fl = [];
  if (a.flags && a.flags.okxCopy) fl.push('крипта: данные из сохранённой копии');
  if (a.flags && a.flags.binance) fl.push('крипта: цены с Binance, OKX недоступен');
  if (a.flags && a.flags.alt) fl.push('крипта: цены с биржи ' + a.flags.alt);
  if (a.flags && a.flags.moexCopy) fl.push('Мосбиржа: данные из сохранённой копии');
  const errs = Object.entries(a.errors || {}).map(([tf, m]) => `${tf}: ${m}`);
  return `<div class="hzv"><h3 style="margin:4px 0">Три горизонта</h3>
  <div class="scroll"><table style="width:100%;font-size:12px"><thead>${head}</thead><tbody>${body}</tbody></table></div>
  ${a.conflicts && a.conflicts.length ? `<p><b>${esc(a.conflicts.join(' '))}</b> Горизонты считаются независимо: у каждого свои таймфреймы и правила, расхождение показывает разные условия рынка, а не ошибку.</p>` : ''}
  ${st.ex ? explainHtml(a, st.ex.split(':')[0], st.ex.split(':')[1]) : ''}
  <details open><summary><b>${esc(HZN[st.hz])}: причины и данные</b></summary>
   <ul>${(r.reasons || []).map((x) => `<li>${esc(x)}</li>`).join('')}${(r.quality.reasons || []).filter((x) => !(r.reasons || []).join(' ').includes(x)).map((x) => `<li class="hint">Данные: ${esc(x)}</li>`).join('')}</ul>
   ${tfRows ? `<div class="scroll"><table style="font-size:12px"><tr><th>Таймфрейм</th><th>Роль</th><th>Свечей</th><th>EMA, MACD, RSI</th></tr>${tfRows}</table></div>` : ''}
  </details>
  <p class="hint">Рассчитано ${esc(new Date(a.at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }))}, ядро ${esc(r.core || '')}. Сила сигнала это согласие индикаторов, а не вероятность прибыли. ${fl.length ? esc(fl.join('; ')) + '. ' : ''}${errs.length ? 'Не загрузилось: ' + esc(errs.join('; ')) + '. ' : ''}Список активов, светофор и технический блок ниже пока считаются прежним способом и могут отличаться от этого результата. <button type="button" class="mini" data-refresh="1">Обновить</button></p></div>`;
}

// ---------- Подключение к странице ----------
const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);
function run(box, asset) {
  box.innerHTML = '<p class="hint">Загружаю свечи для трёх горизонтов…</p>';
  feed.analyze(asset).then((a) => { if (!box.isConnected) return; box.__a = a; draw(box); }).catch((e) => { if (box.isConnected) box.innerHTML = '<p class="hint">Три горизонта не загрузились: ' + esc(e.message) + '</p>'; });
}
function draw(box) { box.innerHTML = hzHtml(box.__a, box.__st); }
function newBox(asset) {
  const box = document.createElement('div');
  box.className = 'hzBox'; box.style.cssText = 'margin:10px 0'; box.__st = { hz: 'mid', ex: null }; box.__asset = asset;
  box.addEventListener('click', (e) => {
    const h = e.target.closest && e.target.closest('[data-hz]'), x = e.target.closest && e.target.closest('[data-ex]'), rf = e.target.closest && e.target.closest('[data-refresh]');
    if (rf) { feed.clear(); run(box, box.__asset); return; }
    if (h) { box.__st = { hz: h.dataset.hz, ex: null }; draw(box); }
    if (x) { box.__st = { hz: x.dataset.ex.split(':')[0], ex: box.__st.ex === x.dataset.ex ? null : x.dataset.ex }; draw(box); }
  });
  run(box, asset);
  return box;
}

let pending = null;
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const tr = e.target && e.target.closest ? e.target.closest('#scanTbl tr[data-id]') : null;
    if (!tr || e.target.closest('[data-fav]')) return;
    const on = document.querySelector('#mkt .on'), d = (on && on.dataset) || {};
    pending = { market: d.m === 'stocks' ? 'stocks' : 'crypto', kind: d.kind || '', id: tr.dataset.id, name: tr.children[1] ? tr.children[1].textContent.trim() : tr.dataset.id };
  }, true);
}

function mountSheet() {
  const lights = $('shLights');
  if (!lights || !pending || lights.parentNode.querySelector('.hzBox')) return;
  lights.parentNode.insertBefore(newBox(pending), $('assetPro') || lights);
}

// Карточка «Общего анализа»: актив определяется по заголовку «Код ... · сектор · Long» и по результатам последнего просмотра.
async function mountCard() {
  const card = document.querySelector('#ogD .card-og');
  if (!card || card.querySelector('.hzBox')) return;
  const hint = card.querySelector('p.hint'), m = hint && /Код\s+(\S+)/.exec(hint.textContent);
  if (!m) return;
  let lastRun = null; try { lastRun = (await import('./engine/scan.js')).lastRun; } catch { /* без списка */ }
  const dir = /·\s*Short\s*$/.test(hint.textContent.trim()) ? 'short' : 'long';
  const r = lastRun && lastRun.results.find((x) => x.id === m[1] && x.dir === dir) || lastRun && lastRun.results.find((x) => x.id === m[1]);
  if (!r || card.querySelector('.hzBox')) return;
  hint.after(newBox({ market: classFrom(r.market), id: r.id, name: r.name }));
}

let queued = false;
const tick = () => { queued = false; mountSheet(); mountCard(); };
if (typeof document !== 'undefined') {
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(tick); } }).observe(document.body, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick); else tick();
}
