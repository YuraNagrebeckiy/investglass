// Покупка и продажа валюты в разделе «Валюты»: счёт брокера, курс с источником и возрастом, окно подтверждения с итогом.
// Деньги проходят через общий Ledger (ledgerstore.js), остатки видны в «Кабинете».
import { CURRENCIES, quote, buyFx, sellFx } from './engine/fxops.js';
import { withMeta, isFresh, describeTrade, ageText } from './engine/quotes.js';
import * as moex from './data/moex.js';
import { store } from './ledgerstore.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rub = (x) => new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x || 0) + ' ₽';
const sg = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + rub(Math.abs(x));
const num4 = (x) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 }).format(x || 0);
const getJ = (p) => fetch(p, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

let fees = null, fxFees = null, msg = '', busy = false;
const quotes = {}, ui = { key: '', cur: 'USD', qty: '' };

// Комиссия брокера за валюту: из config/fxfees.json, иначе ставка по акциям этого тарифа (с предупреждением).
function fxFee(b) {
  const own = fxFees && fxFees.brokers && fxFees.brokers[b.brokerId];
  if (own) return { rate: own.rate, verify: !!own.verify, note: own.source };
  const t = ((fees && fees.brokers) || []).find((x) => x.id === b.brokerId);
  return { rate: t ? t.brokerRate + (t.exchangeStock || 0) : 0.001, verify: true, note: 'ставка за валюту для этого тарифа не загружена: взята ставка по акциям, уточните у брокера' };
}

async function fetchQuote(cur) {
  const spread = (fxFees && fxFees.spread) || 0.0002;
  try {
    const r = await moex.fx(cur, '1d'), last = r.candles[r.candles.length - 1];
    if (last && last.c > 0) quotes[cur] = withMeta(quote(last.c, spread), { source: r.source, asOf: last.t * 1000 });
  } catch (e) { msg = '⚠ Курс ' + cur + ' не загрузился: ' + e.message; }
}

function draw() {
  const box = $('fxTrade'); if (!box) return;
  const st = store.read(), bs = st.brokers;
  if (!bs.some((b) => b.key === ui.key)) ui.key = bs.length ? bs[0].key : '';
  const b = bs.find((x) => x.key === ui.key), q = quotes[ui.cur], f = b ? fxFee(b) : null;
  const held = b ? CURRENCIES.filter((c) => store.cash(b, c) > 0).map((c) => `${c}: ${num4(store.cash(b, c))}`).join(', ') : '';
  const qline = q ? `${ui.cur}: покупка ${num4(q.ask)} ₽, продажа ${num4(q.bid)} ₽ (${q.live ? 'биржа, получен ' + ageText(Date.now() - q.fetched) : 'не биржевой, данные ' + (q.asOf ? ageText(Date.now() - q.asOf) : 'время неизвестно')}). Источник: ${esc(q.src)}.` : 'Курс загружается при нажатии «Купить» или «Продать».';
  box.innerHTML = `<h2>Покупка и продажа валюты</h2>
  <p class="hint">Сделки проводятся на виртуальном счёте брокера и сразу видны в «Кабинете». Покупка идёт по цене продавца, продажа по цене покупателя. Налог с прибыли по валюте платите сами (3-НДФЛ).</p>
  ${bs.length ? `<div class="row"><label>Счёт брокера<select id="fxtBrk">${bs.map((x) => `<option value="${esc(x.key)}"${x.key === ui.key ? ' selected' : ''}>${esc(x.name)}: ${rub(x.cash.RUB)}</option>`).join('')}</select></label>
  <label>Валюта<select id="fxtCur">${CURRENCIES.map((c) => `<option${c === ui.cur ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
  <label>Количество<input id="fxtQty" type="number" inputmode="decimal" step="any" min="0" value="${esc(ui.qty)}" style="max-width:150px"></label></div>
  <div class="row"><button class="btn sm" id="fxtBuy">Купить</button><button class="btn sm ghost" id="fxtSell">Продать</button></div>
  <p class="hint">${esc(qline)}${f ? ' Комиссия ' + (f.rate * 100).toFixed(3).replace('.', ',') + ' % с каждой сделки' + (f.verify ? ' (сверьте с вашим тарифом)' : '') + '.' : ''}${held ? ' На счёте: ' + esc(held) + '.' : ''}</p>` : '<p class="hint">Брокеров пока нет. Откройте «Кабинет», добавьте брокера и заведите деньги на его счёт: после этого здесь можно покупать валюту.</p>'}
  ${msg ? `<div class="note">${esc(msg)}</div>` : ''}`;
  const keep = () => { ui.key = $('fxtBrk').value; ui.cur = $('fxtCur').value; ui.qty = $('fxtQty').value; };
  if (bs.length) {
    $('fxtBrk').onchange = () => { keep(); draw(); };
    $('fxtCur').onchange = () => { keep(); draw(); };
    $('fxtQty').oninput = keep;
    $('fxtBuy').onclick = () => { keep(); trade('buy'); };
    $('fxtSell').onclick = () => { keep(); trade('sell'); };
  }
}

async function trade(side) {
  if (busy) return;
  busy = true; msg = '';
  try {
    const { key, cur } = ui, qty = parseFloat(String(ui.qty).replace(',', '.'));
    if (!(qty > 0)) { msg = '⚠ Укажите количество валюты.'; return; }
    if (!isFresh(quotes[cur])) await fetchQuote(cur);
    const q = quotes[cur];
    if (!isFresh(q)) { msg = msg || '⚠ Актуальный курс не загрузился, сделка невозможна: проверьте связь и повторите.'; return; }
    const b = store.read().brokers.find((x) => x.key === key);
    if (!b) { msg = '⚠ Счёт брокера не найден.'; return; }
    const f = fxFee(b), d = describeTrade({ side, cur, qty, q, feeRate: f.rate });
    if (!confirm(d.text)) { msg = 'Сделка отменена.'; return; }
    const args = { cur, qty, price: d.price, feeRate: f.rate };
    const c = store.run((s) => (side === 'buy' ? buyFx(s, key, args) : sellFx(s, key, args)), { extra: { src: q.src, live: q.live, rateAt: q.asOf } });
    if (c.error) msg = '⚠ ' + c.error;
    else if (side === 'buy') { msg = 'Куплено ' + qty + ' ' + cur + '.'; ui.qty = ''; }
    else { msg = 'Продано ' + qty + ' ' + cur + ', результат ' + sg(c.gain) + (c.gain > 0 ? ': налог платите сами.' : '.'); ui.qty = ''; }
  } finally { busy = false; draw(); }
}

async function mount() {
  if (!store || $('fxTrade')) return;
  const sec = $('fx'); if (!sec) return;
  const card = document.createElement('div');
  card.id = 'fxTrade'; card.className = 'card glass';
  sec.insertBefore(card, sec.firstElementChild ? sec.firstElementChild.nextSibling : null);
  [fees, fxFees] = await Promise.all([getJ('config/fees.json'), getJ('config/fxfees.json')]);
  draw();
  window.addEventListener('ig-ledger', draw);
}
if (typeof document !== 'undefined') {
  let tries = 0;
  const wait = () => { if ($('fx')) mount(); else if (tries++ < 100) setTimeout(wait, 200); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wait); else wait();
}
