// Блок «Расчёт на вашу сумму» в карточке актива из «Общего анализа»: сумма, брокер или биржа, комиссия, риск-менеджмент
// с жёсткими лимитами и фиксация сделки в журнале (параметры запечатываются, дальше их видно как «🔒» или «изменено»).
import * as journal from './journal.js';
import { lastRun, HZ } from './engine/scan.js';
import { buildPosition, currencyOf, LIMITS } from './engine/position.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
const MARKET_BY_LABEL = { 'Крипта': 'crypto', 'Акция': 'stock', 'Фонд': 'fund', 'Металл': 'metal', 'Валюта': 'fx' };
const PREF = 'ig_og_prefs';
const prefs = () => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem(PREF, JSON.stringify({ ...prefs(), ...p })); } catch { /* нет места */ } };
let current = null, fees = null, calcState = null, armed = null;

async function loadFees() {
  if (!fees) fees = await fetch('config/fees.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  return fees;
}

function formHtml(r) {
  const p = prefs(), crypto = r.market === 'crypto', cur = currencyOf(r.market);
  const lastEq = (journal.all().find((x) => currencyOf(x.market) === cur && +x.equity > 0) || {}).equity;
  const eq = (p.equity && p.equity[cur]) || lastEq || '';
  const brokers = (fees && fees.brokers) || [], exs = fees && fees.crypto ? Object.entries(fees.crypto) : [];
  const defBroker = p.broker || (brokers.find((b) => b.id === 'vtb_base') || brokers[0] || {}).id;
  const venue = crypto
    ? `<div class="two"><label>Биржа<select id="tpEx">${exs.map(([k, v]) => `<option value="${esc(k)}"${k === (p.exchange || 'okx') ? ' selected' : ''}>${esc(v.name || k)}</option>`).join('')}</select></label><label>Заявка<select id="tpOrd"><option value="taker">Taker (по рынку)</option><option value="maker"${p.ord === 'maker' ? ' selected' : ''}>Maker (лимитная)</option></select></label></div><label>Плечо (1 — без плеча)<input id="tpLev" type="number" step="0.5" min="1" value="${esc(p.lev || 1)}"></label>`
    : `<label>Брокер<select id="tpBr">${brokers.map((b) => `<option value="${esc(b.id)}"${b.id === defBroker ? ' selected' : ''}>${esc(b.name)}${b.verify ? ' (сверьте тариф)' : ''}</option>`).join('')}</select></label>`;
  return `<div id="tpBox" style="margin-top:18px;padding:12px 14px;border-radius:16px;background:var(--kpi,rgba(120,140,170,.12))">
  <h3 style="margin-top:0">Расчёт на вашу сумму</h3>
  <p class="hint">Укажите сумму и брокера: приложение посчитает объём, стоп, цель и убыток с комиссиями, проверит жёсткие лимиты (риск на сделку не выше ${LIMITS.maxRiskPct} %, суммарный риск открытых позиций не выше ${LIMITS.maxOpenRiskPct} %) и зафиксирует сделку в журнале.</p>
  <div class="two"><label>Сумма, ${cur}<input id="tpEq" type="number" step="any" min="0" value="${esc(eq)}"></label><label>Риск на сделку, %<input id="tpRisk" type="number" step="0.1" min="0.1" value="${esc(p.risk || 1)}"></label></div>
  ${venue}
  <label>Своя комиссия, % за сторону (необязательно, заменяет тариф)<input id="tpFee" type="number" step="any" min="0" placeholder="например 0,05"></label>
  <button class="btn sm" id="tpCalc" type="button">Рассчитать</button>
  <div id="tpOut" style="margin-top:10px"></div></div>`;
}

function feeFor(r) {
  const custom = parseFloat(String($('tpFee').value).replace(',', '.'));
  if (Number.isFinite(custom) && custom > 0) return { rate: custom / 100, label: 'своя комиссия', venue: 'custom', ord: '' };
  if (r.market === 'crypto') { const ex = $('tpEx').value, ord = $('tpOrd').value, v = fees && fees.crypto && fees.crypto[ex]; return { rate: v ? v.spot[ord] : 0.001, label: (v ? v.name : ex) + ', ' + ord, venue: ex, ord }; }
  const b = ((fees && fees.brokers) || []).find((x) => x.id === $('tpBr').value);
  return { rate: b ? b.brokerRate + b.exchangeStock : 0.001, label: b ? b.name : 'тариф по умолчанию', venue: b ? b.id : '', ord: '' };
}

function calc() {
  const r = current, crypto = r.market === 'crypto', cur = currencyOf(r.market), out = $('tpOut');
  const equity = parseFloat($('tpEq').value), riskPct = parseFloat(String($('tpRisk').value).replace(',', '.')), lev = crypto ? Math.max(1, parseFloat($('tpLev').value) || 1) : 1;
  const fee = feeFor(r);
  if (!(equity > 0)) { out.innerHTML = '<p class="bad">Введите сумму больше нуля.</p>'; return; }
  const res = buildPosition(r, { equity, riskPct, feeRate: fee.rate, leverage: lev, borrowDaily: crypto && lev > 1 && fees && fees.crypto && fees.crypto.okx ? fees.crypto.okx.borrowDailyUSDT : 0, open: journal.all(), cfg: HZ[r.horizon] });
  const p = res.p;
  armed = null; calcState = { res, equity, riskPct, lev, fee };
  const tax = !crypto && p.rewardNet > 0 ? p.rewardNet * 0.87 : null;
  const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
  const table = res.qty > 0 ? `<div class="scroll"><table>${row('Направление', r.dir === 'long' ? 'Long' : 'Short')}${row('Вход', px(r.price))}${row('Стоп', px(p.stop))}${row('Цель', px(p.tp))}${row('Объём', nf(res.qty, 8))}${row('Сумма позиции', nf(p.notional) + ' ' + cur)}${row('Свои деньги в сделке', nf(p.margin) + ' ' + cur)}${row('Максимальный убыток с комиссиями', '−' + nf(p.lossNet) + ' ' + cur + ' (' + nf(res.lossPct) + ' % капитала)')}${row('Прибыль по цели после комиссий', '+' + nf(p.rewardNet) + ' ' + cur + (tax != null ? ', после налога 13 % около +' + nf(tax) + ' ' + cur : ''))}${row('Комиссии (' + esc(fee.label) + ', ' + nf(fee.rate * 100, 3) + ' % за сторону)', nf(p.feesAtTp) + ' – ' + nf(p.feesAtStop) + ' ' + cur)}${row('Прибыль к риску после комиссий', nf(p.rrNet, 2))}${row('Безубыток', px(p.breakeven))}</table></div>` : '';
  const checks = `<ul>${res.checks.map((c) => `<li>${c.ok ? '✅' : c.hard ? '⛔' : '⚠️'} ${esc(c.text)}</li>`).join('')}</ul>`;
  const lot = r.market === 'crypto' ? '' : '<p class="hint">Объём округлён вниз до целого числа единиц. Размер лота по бумаге уточните у брокера: заявка может требовать кратного лоту количества.</p>';
  const btn = res.ok ? '<button class="btn" id="tpFix" type="button">Зафиксировать в журнале</button>' : '<p class="bad"><b>Запись в журнал недоступна:</b> не пройдены жёсткие проверки (⛔). Измените сумму или риск, лимиты обойти нельзя.</p>';
  out.innerHTML = table + checks + lot + btn + '<div id="tpMsg" class="hint" style="margin-top:6px"></div>';
  savePrefs({ equity: { ...(prefs().equity || {}), [cur]: equity }, risk: riskPct, ...(crypto ? { exchange: $('tpEx').value, ord: $('tpOrd').value, lev } : { broker: $('tpBr').value }) });
  const f = $('tpFix'); if (f) f.onclick = () => fix(f);
}

function fix(btn) {
  const r = current, s = calcState; if (!s || !s.res.ok) return;
  if (armed !== s) {
    armed = s; btn.textContent = 'Подтвердите: стоп, цель и объём будут зафиксированы';
    setTimeout(() => { if (armed === s && $('tpFix')) { armed = null; $('tpFix').textContent = 'Зафиксировать в журнале'; } }, 8000);
    return;
  }
  const p = s.res.p, crypto = r.market === 'crypto', cfg = HZ[r.horizon];
  const rec = journal.add({
    market: crypto ? 'crypto' : 'stocks', symbol: r.id, dir: r.dir, price: r.price, stop: p.stop, tp: p.tp, qty: s.res.qty, equity: s.equity, riskPct: s.riskPct,
    lev: s.lev, inst: 'spot', exchange: crypto ? s.fee.venue : undefined, broker: crypto ? undefined : s.fee.venue, ord: crypto ? s.fee.ord : undefined, feeRate: s.fee.rate,
    horizon: r.horizon, source: 'og', consensus: r.consensus, lights: { ...r.lights, overall: 'green' },
    plan: { feesAtTp: p.feesAtTp, feesAtStop: p.feesAtStop, rrNet: p.rrNet, rewardNet: p.rewardNet, lossNet: p.lossNet, breakeven: p.breakeven, notional: p.notional, margin: p.margin },
    planNote: `Общий анализ, ${cfg.label.toLowerCase()}. Стоп ${cfg.stopK}×ATR, цель ${cfg.tpK}×ATR, прибыль к риску после комиссий ${nf(p.rrNet, 2)}. Комиссия ${esc(s.fee.label)}.`,
    locked: true,
  });
  armed = null;
  const tbl = $('jTbl'); if (tbl) journal.render(tbl);
  $('tpOut').innerHTML = `<p class="good"><b>Сделка записана в журнал и зафиксирована</b> (${esc(r.name)}, ${r.dir === 'long' ? 'Long' : 'Short'}, объём ${nf(s.res.qty, 8)}, стоп ${px(p.stop)}, цель ${px(p.tp)}). В журнале рядом с активом стоит значок 🔒; если параметры изменят, он сменится на «изменено». Закрывайте сделку через журнал, цену выхода можно будет проверить.</p><p class="hint">Приложение само не отправляет заявки брокеру: сделку нужно открыть у брокера вручную по этим параметрам.</p>`;
  void rec;
}

async function mount(card) {
  await loadFees();
  if (!current || card.querySelector('#tpBox')) return;
  card.insertAdjacentHTML('beforeend', formHtml(current));
  const b = $('tpCalc'); if (b) b.onclick = calc;
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const tr = e.target && e.target.closest ? e.target.closest('#ogT tr[data-i]') : null;
    if (!tr) return;
    const name = tr.children[0].textContent.trim(), market = MARKET_BY_LABEL[tr.children[1].textContent.trim()], dir = tr.children[2].textContent.trim().startsWith('Long') ? 'long' : 'short';
    current = lastRun.results.find((x) => x.name === name && x.market === market && x.dir === dir) || null; calcState = null; armed = null;
  }, true);
  new MutationObserver(() => {
    const card = document.querySelector('#ogD .card-og');
    if (card && current && !card.querySelector('#tpBox') && !card.dataset.tp) { card.dataset.tp = '1'; mount(card); }
  }).observe(document.body, { childList: true, subtree: true });
}
