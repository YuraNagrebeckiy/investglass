// Обучение прямо в «Общем анализе»: общий справочник по индикаторам и блок «Почему актив прошёл проверки» в карточке с пояснением каждого числа.
import { lastRun, HZ } from './engine/scan.js';
import { TOPICS, ORDER, lightName, lightNote } from './learndata.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
const dot = (l) => `<i class="dot ${esc(l)}"></i>`;
const MARKET_BY_LABEL = { 'Крипта': 'crypto', 'Акция': 'stock', 'Фонд': 'fund', 'Металл': 'metal', 'Валюта': 'fx' };

export const topicHtml = (k) => {
  const t = TOPICS[k];
  return `<details><summary><b>${esc(t.title)}</b>: ${esc(t.short)}</summary><p><b>Что это.</b> ${esc(t.what)}</p><p><b>Как читать.</b> ${esc(t.read)}</p><p><b>Как пользоваться.</b> ${esc(t.use)}</p><p><b>Ловушки.</b> ${esc(t.trap)}</p><p class="hint"><b>Настройка в приложении.</b> ${esc(t.cfg)}</p></details>`;
};

export const panelHtml = () => `<details style="margin-top:10px"><summary><b>Как читать индикаторы и условия отбора</b></summary>${ORDER.map(topicHtml).join('')}<p class="hint">Справка учебная. Индикаторы описывают прошлое поведение цены и не гарантируют будущего результата.</p></details>`;

// Разбор конкретного актива: каждое условие, его значение и что оно значит.
export function whyHtml(r) {
  const cfg = r.cfg ? { ...HZ[r.horizon], ...r.cfg } : HZ[r.horizon], side = r.dir === 'short' ? 'short' : 'Long';
  const per = Object.entries(r.detail || {}).map(([tf, l]) => `<li><b>${esc(tf)}</b>: тренд ${dot(l.ema)} ${esc(lightName(l.ema))}. ${esc(lightNote('ema', l.ema, l.rsiValue, r.dir))} Импульс ${dot(l.macd)} ${esc(lightName(l.macd))}. ${esc(lightNote('macd', l.macd, l.rsiValue, r.dir))} ${dot(l.rsi)} ${esc(lightNote('rsi', l.rsi, l.rsiValue, r.dir))}</li>`).join('');
  const dist = Math.abs(r.price - r.stop);
  const vol = Number.isFinite(r.volRatio) ? `Объём последней закрытой свечи ${nf(r.volRatio, 2)} от среднего: ${r.volRatio >= 1 ? 'выше обычного, интерес к движению есть' : 'ниже среднего, но выше порога 0,5'}.` : 'Объёма в данных нет (например, валюта), эта проверка не применялась.';
  const s = r.structure;
  const last = s && s.last ? `${s.last.type === 'CHOCH' ? 'CHoCH' : 'BOS'} ${s.last.dir === 1 ? 'вверх' : 'вниз'}, ${s.last.age === 0 ? 'на последней свече' : s.last.age + ' св. назад'}` : null;
  const struct = s ? (s.ok === null ? `<li><b>Структура рынка</b>: ${esc(s.note)} Правило не применялось.</li>` : `<li><b>Структура рынка (свинги по ${s.len} св.)</b>: последний пробой — ${esc(last || 'нет')}. ${s.last && s.last.type === 'CHOCH' ? 'CHoCH — первый пробой против прежнего тренда, ранний сигнал смены. ' : 'BOS — продолжение тренда. '}${s.support != null ? 'Опорный свинг для стопа: ' + px(s.support) + '. ' : ''}${s.quality === 'pullback' ? 'Цена рядом со своей свежей зоной (order block или fair value gap): вход на откате, это улучшает качество сделки. ' : 'Цена не у зоны интереса: вход по тренду, не на откате. '}Свежей противоположной зоны на пути к цели ближе ${cfg.struct.blockK} ATR нет.</li>`) : '';
  return `<div class="card-og-why" style="margin:12px 0;padding:10px 12px;border-radius:14px;background:rgba(120,140,170,.12)"><h3 style="margin-top:0">Почему актив прошёл проверки</h3>
  <p class="hint">Горизонт «${esc(cfg.label.toLowerCase())}», сделка ${esc(side)}. Каждая строка — одно условие отбора, значение и его смысл.</p><ul>${per}
  <li><b>Согласие индикаторов</b>: ${nf(r.consensus * 100, 0)} % — доля голосов EMA, MACD и RSI в сторону сделки с учётом веса таймфреймов.</li>
  <li><b>Размах цены (ATR)</b>: ${nf(r.atrPct, 2)} % за свечу ${esc(r.mainTf)}. Стоп ${cfg.stopK}×ATR — это ${px(dist)}, то есть ${px(r.stop)}; цель ${cfg.tpK}×ATR — ${px(r.tp)}.</li>
  <li><b>Объём</b>: ${esc(vol)}</li>${struct}
  <li><b>Прибыль к риску после комиссий</b>: ${nf(r.rr, 2)} при пороге ${cfg.minRR}. ${r.rr >= 2 ? 'Запас хороший.' : 'Запас умеренный: комиссии заметно уменьшают прибыль.'}</li></ul>
  <p class="hint">Что делать дальше: проверьте, что вы согласны с уровнем стопа и объёмом, затем посчитайте сделку на свою сумму ниже. Если один из показателей кажется непонятным, откройте справку «Как читать индикаторы» вверху списка.</p></div>`;
}

if (typeof document !== 'undefined') {
  let current = null;
  document.addEventListener('click', (e) => {
    const tr = e.target && e.target.closest ? e.target.closest('#ogT tr[data-i]') : null;
    if (!tr) return;
    const name = tr.children[0].textContent.trim(), market = MARKET_BY_LABEL[tr.children[1].textContent.trim()], dir = tr.children[2].textContent.trim().startsWith('Long') ? 'long' : 'short';
    current = lastRun.results.find((x) => x.name === name && x.market === market && x.dir === dir) || null;
  }, true);
  new MutationObserver(() => {
    const card = document.querySelector('#ogD .card-og');
    if (!card || !current || card.dataset.why) return;
    const anchor = [...card.querySelectorAll('h3')].find((h) => /^Свечной анализ/.test(h.textContent));
    if (!anchor) return;
    card.dataset.why = '1';
    anchor.insertAdjacentHTML('beforebegin', whyHtml(current));
  }).observe(document.body, { childList: true, subtree: true });
}
