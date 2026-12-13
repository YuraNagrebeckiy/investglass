// Блок «Расчёт на вашу сумму» в карточке актива из «Общего анализа»: сумма, брокер или биржа, комиссия, перенос позиции, налог, риск-менеджмент
// (свои деньги без плеча: предупреждения; заёмные средства брокера или биржи из выпадающего списка, шорт и строгий режим: жёсткие лимиты), пояснения простыми словами, инструкция по заявкам у брокера и фиксация сделки в журнале вместе с рекомендацией.
// Тариф брокера, ставки переноса и налога берутся из config/fees.json, config/margin.json и config/tax.json: выбирать нужно только тариф.
import * as journal from './journal.js';
import { lastRun, HZ } from './engine/scan.js';
import { buildPosition, currencyOf, LIMITS } from './engine/position.js';
import { taxPlan } from './engine/tax.js';
import { NIGHTS } from './engine/margin.js';
import { openPositions, recommend, explain, brokerSteps } from './engine/tradeguide.js';
import { borrowOptions, borrowNote, loanPct, wipeOutPct } from './engine/borrow.js';
import { setupFromResult } from './engine/report.js';
import { loadOverrides, profileFor, diffOverride } from './engine/profile.js';
import { kFromLevels, levelsRecord } from './engine/levels.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
const MARKET_BY_LABEL = { 'Крипта': 'crypto', 'Акция': 'stock', 'Фонд': 'fund', 'Металл': 'metal', 'Валюта': 'fx' };
const PREF = 'ig_og_prefs';
const prefs = () => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } };
const savePrefs = (p) => { try { localStorage.setItem(PREF, JSON.stringify({ ...prefs(), ...p })); } catch { /* нет места */ } };
// Стоп, тейк и порог прибыли к риску берутся из настроек, с которыми актив прошёл отбор (r.cfg); без них действуют стандартные значения горизонта.
const effCfg = (r) => ({ ...HZ[r.horizon], ...(r.cfg || {}) });
// Рекомендованные приложением уровни стопа и тейка (по настройкам отбора): от них отсчитывается ваша ручная правка перед входом.
const recoLevels = (r) => { const c = effCfg(r), d = r.dir === 'short' ? -1 : 1; return { stop: r.price - d * c.stopK * r.atr, tp: r.price + d * c.tpK * r.atr }; };
let current = null, fees = null, taxCfg = null, marginCfg = null, rates = null, calcState = null, armed = null;

const getJson = (p) => fetch(p, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
async function loadFees() {
  if (!fees) fees = await getJson('config/fees.json');
  if (!taxCfg) taxCfg = await getJson('config/tax.json');
  if (!marginCfg) marginCfg = await getJson('config/margin.json');
  if (!rates) rates = await getJson('config/rates.json');
  return fees;
}
const marginOf = (id) => (marginCfg && marginCfg.brokers && marginCfg.brokers[id]) || null;

// Всё, что известно о выбранном тарифе: ставка брокера и биржи, абонентская плата, пометка о проверке.
const brokerInfo = (b) => `${b.name}: брокер ${nf(b.brokerRate * 100, 3)} %${b.exchangeStock ? ' и биржа ' + nf(b.exchangeStock * 100, 3) + ' %' : ''} за сторону${b.monthlyFee ? '; абонентская плата ' + nf(b.monthlyFee, 0) + ' ₽ в месяц' + (b.monthlyFeeOnlyIfTrades ? ' (только в месяцы со сделками)' : '') : ''}${b.verify ? '; ставки сверьте со своим договором' : ''}`;
const marginInfo = (id) => {
  const m = marginOf(id);
  if (id === 'custom') return 'Для своего тарифа ставку переноса приложение не знает: укажите комиссию сами, а плату за перенос уточните у брокера.';
  if (!m) return 'Ставка переноса позиции на следующий день для этого тарифа не загружена: уточните её у брокера. Внутри дня перенос обычно бесплатен.';
  const parts = [];
  if (m.tiers) parts.push('перенос через ночь по ступеням от размера позиции (например до 50 000 ₽ — 40 ₽ за сутки)');
  if (Number.isFinite(m.shortYear)) parts.push('шорт ' + nf(m.shortYear * 100, 1) + ' % годовых');
  if (Number.isFinite(m.longOverKey)) parts.push('заём рублей: ключевая ставка + ' + nf(m.longOverKey * 100, 1) + ' % годовых');
  return 'Перенос на следующий день: ' + parts.join('; ') + '. ' + (m.intraday ? 'Внутри дня: ' + m.intraday + '. ' : '') + (m.verify ? 'Ставки сверьте со своим тарифом.' : '');
};

function formHtml(r) {
  const p = prefs(), crypto = r.market === 'crypto', cur = currencyOf(r.market);
  const lastEq = (journal.all().find((x) => currencyOf(x.market) === cur && +x.equity > 0) || {}).equity;
  const eq = (p.equity && p.equity[cur]) || lastEq || '';
  const brokers = (fees && fees.brokers) || [], exs = fees && fees.crypto ? Object.entries(fees.crypto) : [];
  const defBroker = p.broker || (brokers.find((b) => b.id === 'vtb_base') || brokers[0] || {}).id;
  const nights = Number.isFinite(+p.nights) && p.nightsFor === r.horizon ? +p.nights : NIGHTS[r.horizon] ?? 0;
  const venue = crypto
    ? `<div class="two"><label>Биржа<select id="tpEx">${exs.map(([k, v]) => `<option value="${esc(k)}"${k === (p.exchange || 'okx') ? ' selected' : ''}>${esc(v.name || k)}</option>`).join('')}</select></label><label>Заявка<select id="tpOrd"><option value="taker">Taker (по рынку)</option><option value="maker"${p.ord === 'maker' ? ' selected' : ''}>Maker (лимитная)</option></select></label></div>${borrowHtml(r)}
       <details><summary>Моя ставка отличается (VIP-уровень, скидка за токен биржи)</summary><label>Своя комиссия, % за сторону<input id="tpFee" type="number" step="any" min="0" placeholder="например 0,05"></label></details>`
    : `<label>Ваш тариф<select id="tpBr">${brokers.map((b) => `<option value="${esc(b.id)}"${b.id === defBroker ? ' selected' : ''}>${esc(b.name)}${b.verify ? ' (сверьте тариф)' : ''}</option>`).join('')}</select></label>
       <div id="tpBrInfo" class="hint"></div>
       <label id="tpFeeBox" style="display:none">Своя комиссия, % за сторону (брокер и биржа вместе)<input id="tpFee" type="number" step="any" min="0" placeholder="например 0,05"></label>
       ${borrowHtml(r)}
       <div id="tpNightsBox"${r.dir === 'short' ? '' : ' style="display:none"'}><label>Сколько ночей вы планируете держать ${r.dir === 'short' ? 'шорт' : 'заём'} (0 — закрою в тот же день до конца торгов)<input id="tpNights" type="number" min="0" step="1" value="${esc(nights)}"></label><p class="hint">Для режима «${esc(HZ[r.horizon].label.toLowerCase())}» по умолчанию ${NIGHTS[r.horizon] ?? 0} ноч. Каждая ночь с открытым ${r.dir === 'short' ? 'шортом' : 'займом'} стоит денег, внутри дня перенос обычно бесплатен.</p></div>`;
  return `<div id="tpBox" style="margin-top:18px;padding:12px 14px;border-radius:16px;background:var(--kpi,rgba(120,140,170,.12))">
  <h3 style="margin-top:0">Расчёт на вашу сумму</h3>
  <p class="hint">Что указать: <b>сумму</b> — весь капитал на счёте, а не размер позиции; <b>риск на сделку</b> — какую долю капитала вы готовы потерять, если сработает стоп (обычно 0,5–1 %); <b>тариф</b> — ваш реальный тариф у брокера. Остальное (комиссии брокера и биржи, абонентская плата, перенос позиции, НДФЛ) подставится само. Приложение посчитает объём, стоп и цель, проверит риск и свободные деньги, объяснит каждое число и покажет, как выставить заявки у брокера.</p>
  <p class="hint">Покупка своими деньгами без плеча: вы можете войти хоть на всю сумму (поставьте риск 100 %, объём ограничится вашими деньгами), а превышение осторожных ${LIMITS.maxRiskPct} % на сделку и ${LIMITS.maxOpenRiskPct} % суммарно по открытым позициям покажется предупреждением. С заёмными средствами (выпадающий список ниже), в шорт (бумаги в долг у брокера) и в строгом режиме эти лимиты жёсткие. Жёстко всегда проверяется одно: хватает ли свободных денег (капитал минус то, что уже занято открытыми позициями журнала).</p>
  <div class="two"><label>Сумма на счёте, ${cur}<input id="tpEq" type="number" step="any" min="0" value="${esc(eq)}"></label><label>Риск на сделку, %<input id="tpRisk" type="number" step="0.1" min="0.1" value="${esc(p.risk || 1)}"></label></div>
  <div class="two"><label>Мой стоп (пусто: как рекомендует приложение)<input id="tpMyStop" type="number" step="any" min="0" placeholder="${esc(px(recoLevels(r).stop))}"></label><label>Мой тейк (пусто: как рекомендует приложение)<input id="tpMyTp" type="number" step="any" min="0" placeholder="${esc(px(recoLevels(r).tp))}"></label></div>
  <p class="hint">В полях показаны рекомендованные уровни. Если вы впишете свои, объём пересчитается так, чтобы риск остался прежним, а в журнал запишутся оба набора: рекомендация приложения и ваши уровни на входе. После входа стоп и тейк можно двигать, начальные уровни в журнале остаются.</p>
  <label style="display:flex;gap:8px;align-items:center"><input id="tpStrict" type="checkbox"${p.strict ? ' checked' : ''}> Строгий режим: жёсткие лимиты риска даже для своих денег</label>
  ${venue}
  <button class="btn sm" id="tpCalc" type="button">Рассчитать</button>
  <div id="tpOut" style="margin-top:10px"></div></div>`;
}

function feeFor(r) {
  const rawEl = $('tpFee'), raw = parseFloat(String(rawEl ? rawEl.value : '').replace(',', '.')), has = Number.isFinite(raw) && raw > 0;
  if (r.market === 'crypto') {
    const ex = $('tpEx').value, ord = $('tpOrd').value, v = fees && fees.crypto && fees.crypto[ex];
    if (has) return { rate: raw / 100, label: (v ? v.name : ex) + ', своя ставка', venue: ex, ord, broker: null };
    return { rate: v ? v.spot[ord] : 0.001, label: (v ? v.name : ex) + ', ' + ord, venue: ex, ord, broker: null };
  }
  const id = $('tpBr').value, b = ((fees && fees.brokers) || []).find((x) => x.id === id);
  if (id === 'custom' && has) return { rate: raw / 100, label: 'свой тариф', venue: 'custom', ord: '', broker: b || null };
  return { rate: b ? b.brokerRate + b.exchangeStock : 0.001, label: b ? b.name : 'тариф по умолчанию', venue: b ? b.id : '', ord: '', broker: b || null };
}

function refreshBroker() {
  const sel = $('tpBr'); if (!sel) return;
  const b = ((fees && fees.brokers) || []).find((x) => x.id === sel.value), box = $('tpFeeBox'), info = $('tpBrInfo');
  if (box) box.style.display = sel.value === 'custom' ? '' : 'none';
  if (info) info.innerHTML = (b && sel.value !== 'custom' ? esc(brokerInfo(b)) + '. ' : '') + esc(marginInfo(sel.value));
}

function verdictHtml(v) {
  const color = v.level === 'stop' ? 'bad' : v.level === 'ok' ? 'good' : '';
  return `<div style="margin:10px 0;padding:10px 12px;border-radius:12px;background:rgba(120,140,170,.14)"><b class="${color}">${esc(v.title)}</b>${v.reasons.length ? '<ul>' + v.reasons.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : ''}<p class="hint" style="margin:4px 0 0">${esc(v.advice)}</p></div>`;
}

// Выпадающий список заёмных средств: свои деньги, 50 %, 67 %, 80 %, 90 % позиции в долг у брокера (на бирже у биржи). У шорта по акциям выбора нет: вся позиция заёмная.
function borrowHtml(r) {
  const crypto = r.market === 'crypto';
  if (!crypto && r.dir === 'short') return '<p class="hint"><b>Шорт всегда в долг.</b> Вы продаёте бумаги, взятые взаймы у брокера: вся позиция заёмная, а ваши деньги служат обеспечением. Выбирать плечо здесь не нужно. Плата за перенос через ночь указана в расчёте ниже, внутри дня она обычно не берётся.</p>';
  return `<label>${crypto ? 'Заёмные средства биржи (маржа)' : 'Заёмные средства брокера (маржинальная торговля)'}<select id="tpLev">${borrowOptions(crypto).map((o) => `<option value="${o.lev}">${esc(o.label)}</option>`).join('')}</select></label><div id="tpLevInfo" class="hint">${esc(borrowNote(1, crypto))}</div>`;
}

function borrowDetailsHtml(r, res, lev, cur) {
  if (!(lev > 1) || !(res.qty > 0)) return '';
  const p = res.p, crypto = r.market === 'crypto', row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`, who = crypto ? 'у биржи' : 'у брокера';
  return `<details open><summary>Заёмные средства в этой сделке</summary><div class="scroll"><table>${row('Размер позиции', nf(p.notional) + ' ' + cur)}${row('Свои деньги (залог)', nf(p.margin) + ' ' + cur)}${row('Заём ' + who, nf(p.notional - p.margin) + ' ' + cur + ' (' + loanPct(lev) + ' % позиции, плечо 1:' + lev + ')')}${row('Все свои деньги пропадут примерно при ' + (r.dir === 'short' ? 'росте' : 'падении') + ' цены на', nf(wipeOutPct(lev), 1) + ' %')}</table></div><p class="hint">Принудительное закрытие произойдёт раньше этой точки: ${crypto ? 'биржа' : 'брокер'} закрывает позицию, когда маржи остаётся мало${crypto ? '' : ' (минимальная маржа обычно половина начальной)'}. Ваш стоп стоит ближе, поэтому при обычной работе заявок позиция закроется по нему. Но при гэпе (цена перепрыгнула стоп) убыток выйдет больше расчётного, а с заёмными деньгами он может превысить вложенные свои. Точные пороги и ставки берите в условиях ${crypto ? 'биржи' : 'своего брокера'}.</p></details>`;
}

// Обучающий блок про запас денег: что обязательно, а что только осторожная привычка, и сколько уходит в эту сделку.
export function reserveHtml(res, equity, cur) {
  const used = equity > 0 ? (res.p.margin / equity) * 100 : 0, rest = Math.max(0, 100 - used);
  const head = `В эту сделку уходит ${nf(used, 0)} % капитала, остаётся ${nf(rest, 0)} % (с учётом других открытых записей журнала свободно ${nf(res.free)} ${cur}).`;
  const own = res.own
    ? '<p><b>Покупка своими деньгами без плеча.</b> Правила брокера и биржи не требуют оставлять запас: войти можно на всю сумму. Запас здесь только ваша осторожность, фиксированного «правильного» процента нет.</p>'
    : '<p><b>Плечо или шорт.</b> Здесь запас не привычка, а обязательная часть: брокер блокирует обеспечение, и если свободных денег не хватает при движении цены против вас, позицию могут закрыть принудительно, не дожидаясь вашего стопа. Размер обеспечения зависит от бумаги и тарифа, уточните его у брокера.</p>';
  return `<details><summary>Сколько денег оставить в запасе и зачем</summary><p class="hint">${esc(head)}</p>${own}<ul>
  <li><b>Комиссии и округление до лота.</b> Эти суммы небольшие (обычно доли процента), для них хватает нескольких процентов, а не десятков.</li>
  <li><b>Следующая идея.</b> Если всё вложено в одну сделку, на новый сигнал денег нет, а закрывать первую приходится вынужденно. Приложение также не даст открыть сделку, если свободных денег не хватает.</li>
  <li><b>План докупки.</b> Если вы заранее решили докупать на откате, оставьте на это конкретную сумму и запишите условие. Докупка «потому что стало дешевле» без плана превращает ограниченный убыток в большой.</li>
  <li><b>Налог и непредвиденные расходы.</b> Налог с прибыли придётся оплатить деньгами, а не бумагами. Деньги, которые вам понадобятся в ближайшие месяцы, на рынке держать не стоит.</li></ul>
  <p class="hint">Запас не защищает от убытка по стопу: убыток считается от расстояния до стопа, а не от суммы позиции. Он защищает от вынужденных действий.</p></details>`;
}

function calc() {
  const r = current, crypto = r.market === 'crypto', cur = currencyOf(r.market), out = $('tpOut');
  const equity = parseFloat($('tpEq').value), riskPct = parseFloat(String($('tpRisk').value).replace(',', '.')), lev = $('tpLev') ? Math.max(1, parseFloat($('tpLev').value) || 1) : 1;
  const strict = !!($('tpStrict') && $('tpStrict').checked);
  const fee = feeFor(r);
  if (!(equity > 0)) { out.innerHTML = '<p class="bad">Введите сумму больше нуля.</p>'; return; }
  const nEl = $('tpNights'), nights = nEl ? Math.max(0, Math.round(parseFloat(nEl.value) || 0)) : 0;
  const carry = !crypto && (r.dir === 'short' || lev > 1) ? { cfg: marginOf(fee.venue), nights, keyRate: rates && rates.keyRate ? rates.keyRate.value : null } : null;
  const mine = { stop: parseFloat(String(($('tpMyStop') || {}).value || '').replace(',', '.')), tp: parseFloat(String(($('tpMyTp') || {}).value || '').replace(',', '.')) };
  const reco = recoLevels(r), actual = { stop: mine.stop > 0 ? mine.stop : reco.stop, tp: mine.tp > 0 ? mine.tp : reco.tp }, custom = mine.stop > 0 || mine.tp > 0;
  let cfg = effCfg(r);
  if (custom) {
    const k = kFromLevels({ dir: r.dir, entry: r.price, stop: actual.stop, tp: actual.tp, atr: r.atr });
    if (!k.ok) { out.innerHTML = '<p class="bad">' + esc(k.error) + '</p>'; return; }
    cfg = { ...cfg, stopK: k.stopK, tpK: k.tpK };
  }
  const levels = levelsRecord({ dir: r.dir, entry: r.price, atr: r.atr, reco, actual });
  const res = buildPosition(r, { equity, riskPct, feeRate: fee.rate, leverage: lev, strict, borrowDaily: crypto && lev > 1 && fees && fees.crypto && fees.crypto.okx ? fees.crypto.okx.borrowDailyUSDT : 0, open: journal.all(), cfg, carry });
  const p = res.p, L = res.levels || { entry: r.price, stop: p.stop, tp: p.tp };
  const tx = taxPlan({ market: r.market, rewardNet: p.rewardNet, records: journal.all(), cfg: taxCfg, net: (x) => { const q = journal.resultOf(x); return q ? q.net : 0; } });
  const verdict = recommend(res);
  armed = null; calcState = { res, equity, riskPct, lev, fee, tx, nights, carry, verdict, levels, cfg };
  const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
  const taxRows = tx.kind === 'ndfl'
    ? row('НДФЛ с прибыли по цели', '−' + nf(tx.tax) + ' ' + cur + ' (ставка ' + nf(tx.rate * 100, 1) + ' %; налоговая база по закрытым сделкам журнала за ' + tx.year + ' год ' + nf(tx.base, 0) + ' ₽)') + row('Прибыль по цели после комиссий и налога', '+' + nf(p.rewardNet - tx.tax) + ' ' + cur)
    : row('Налог', esc(tx.text));
  const monthly = fee.broker && fee.broker.monthlyFee > 0 ? row('Абонентская плата', nf(fee.broker.monthlyFee, 0) + ' ₽ в месяц' + (fee.broker.monthlyFeeOnlyIfTrades ? ' (только в месяцы со сделками)' : '') + ': в расчёт одной сделки не входит, но при малом объёме сделок заметно уменьшает итог') : '';
  const carryRow = res.carryInfo ? row('Перенос позиции на следующий день', res.carryInfo.nights === 0 ? 'не платится (закрытие в тот же день)' : res.carryInfo.known ? nf(res.carryInfo.perNight) + ' ' + cur + ' за сутки, ' + res.carryInfo.nights + ' ноч., всего ' + nf(res.carryInfo.total) + ' ' + cur + ' (уже учтено в убытке и прибыли)' : esc(res.carryInfo.note)) : '';
  const table = res.qty > 0 ? `<div class="scroll"><table>${row('Направление', r.dir === 'long' ? 'Long' : 'Short')}${row('Вход (цена в заявке)', px(L.entry))}${row('Стоп (цена в заявке)', px(L.stop))}${row('Тейк (цена в заявке)', px(L.tp))}${row('Объём', nf(res.qty, 8))}${row('Сумма позиции', nf(p.notional) + ' ' + cur)}${row('Свои деньги в сделке', nf(p.margin) + ' ' + cur)}${row('Максимальный убыток с комиссиями', '−' + nf(p.lossNet) + ' ' + cur + ' (' + nf(res.lossPct) + ' % капитала)')}${row('Прибыль по цели после комиссий', '+' + nf(p.rewardNet) + ' ' + cur)}${taxRows}${row('Комиссии (' + esc(fee.label) + ', ' + nf(fee.rate * 100, 3) + ' % за сторону)', nf(p.feesAtTp) + ' – ' + nf(p.feesAtStop) + ' ' + cur)}${carryRow}${monthly}${fee.broker ? row('Ваш тариф', esc(brokerInfo(fee.broker))) : ''}${row('Прибыль к риску после комиссий', nf(p.rrNet, 2))}${row('Безубыток', px(p.breakeven))}</table></div>` : '';
  const taxNote = taxCfg && tx.kind === 'ndfl' ? `<details><summary>Налоговая справка</summary><p class="hint">${esc(taxCfg.securities.applies)} ${esc(taxCfg.agent)} ${esc(taxCfg.notIncluded)} Льготы: ${taxCfg.exemptions.map(esc).join(' ')} Источники: ${taxCfg.securities.sources.filter((s) => /^https:\/\//.test(s.url)).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`).join('; ')}.</p></details>` : '';
  const checks = `<ul>${res.checks.map((c) => `<li>${c.ok ? '✅' : c.hard ? '⛔' : '⚠️'} ${esc(c.text)}</li>`).join('')}</ul>`;
  const orisk = res.checks.find((c) => c.id === 'openRisk'), ops = orisk && !orisk.ok ? openPositions(journal.all(), cur) : [];
  const opsHtml = ops.length ? `<details open><summary>Какие записи занимают риск и деньги</summary><div class="scroll"><table><tr><th>Актив</th><th>Напр.</th><th>Убыток по стопу</th><th>Открыта</th></tr>${ops.map((x) => `<tr><td>${esc(x.symbol)}</td><td>${esc(x.dir)}</td><td>${nf(x.loss)} ${cur}</td><td>${esc(String(x.ts || '').slice(0, 10))}</td></tr>`).join('')}</table></div><p class="hint">Если позиция уже закрыта у брокера, закройте её и в журнале кнопкой «Закрыть»: риск и деньги освободятся. Если позиция ещё открыта, помните, что при срабатывании всех стопов вы потеряете сумму из этой таблицы вместе с новой сделкой. ${res.own ? 'Со своими деньгами без плеча это предупреждение, решение за вами.' : 'С плечом, в шорт и в строгом режиме новую сделку открывать нельзя.'}</p></details>` : '';
  const expl = res.qty > 0 ? `<details open><summary>Что означают эти цифры</summary><dl>${explain(r, res, cur).map((e) => `<dt><b>${esc(e.t)}</b></dt><dd>${esc(e.d)}</dd>`).join('')}</dl></details>` : '';
  const reserve = res.qty > 0 ? reserveHtml(res, equity, cur) : '';
  const m = marginOf(fee.venue);
  const steps = res.qty > 0 ? `<details><summary>Как выставить заявки у брокера по шагам</summary><ol>${brokerSteps(r, res, { brokerName: fee.broker ? fee.broker.name : '', intradayNote: m && m.intraday ? 'шорт, закрытый в тот же торговый день, бесплатен: ' + m.intraday + '.' : '' }).map((s) => `<li>${esc(s)}</li>`).join('')}</ol><p class="hint">Названия кнопок в приложениях брокеров меняются: ориентируйтесь на смысл заявки и на справку брокера.</p></details>` : '';
  const lot = res.spec ? '' : '<p class="hint">Размер лота и шаг цены по этой бумаге не загружены: заявка может требовать количества, кратного лоту. Уточните у брокера.</p>';
  const btn = res.ok ? '<button class="btn" id="tpFix" type="button">Зафиксировать в журнале</button>' : '<p class="bad"><b>Запись в журнал недоступна:</b> не пройдены обязательные проверки (⛔). Измените сумму или риск, а если не хватает свободных денег, закройте позицию в журнале.</p>';
  out.innerHTML = verdictHtml(verdict) + table + taxNote + checks + opsHtml + expl + borrowDetailsHtml(r, res, lev, cur) + reserve + steps + lot + btn + '<div id="tpMsg" class="hint" style="margin-top:6px"></div>';
  savePrefs({ equity: { ...(prefs().equity || {}), [cur]: equity }, risk: riskPct, strict, ...(crypto ? { exchange: $('tpEx').value, ord: $('tpOrd').value } : { broker: $('tpBr').value, ...(nEl ? { nights, nightsFor: r.horizon } : {}) }) });
  const f = $('tpFix'); if (f) f.onclick = () => fix(f);
}

// Снимок рекомендации и условий в момент входа: по нему потом можно сверить, что приложение советовало и что получилось.
function recoSnapshot(r, s) {
  const p = s.res.p, m = marginOf(s.fee.venue);
  return {
    v: 1, at: new Date().toISOString(), horizon: r.horizon, dir: r.dir, mainTf: r.mainTf, tfs: r.tfs, consensus: r.consensus, lights: r.lights, detail: r.detail,
    volRatio: r.volRatio ?? null, atr: r.atr, atrPct: r.atrPct, patterns: r.patterns || [], price: r.price, levels: s.res.levels || null, spec: s.res.spec || null,
    verdict: { level: s.verdict.level, title: s.verdict.title, reasons: s.verdict.reasons, advice: s.verdict.advice },
    checks: s.res.checks.map((c) => ({ id: c.id, ok: c.ok, hard: c.hard, text: c.text })),
    tariff: { id: s.fee.venue, label: s.fee.label, rate: s.fee.rate, broker: s.fee.broker ? { name: s.fee.broker.name, brokerRate: s.fee.broker.brokerRate, exchangeStock: s.fee.broker.exchangeStock, monthlyFee: s.fee.broker.monthlyFee || 0, verify: !!s.fee.broker.verify } : null },
    carry: s.res.carryInfo ? { nights: s.res.carryInfo.nights, known: s.res.carryInfo.known, perNight: s.res.carryInfo.perNight, total: s.res.carryInfo.total, annual: s.res.carryInfo.annual, kind: s.res.carryInfo.kind } : null,
    margin: m ? { intraday: m.intraday || '', shortYear: m.shortYear ?? null, longOverKey: m.longOverKey ?? null, tiers: m.tiers ? true : false, verify: !!m.verify } : null,
    keyRate: rates && rates.keyRate ? rates.keyRate.value : null,
    tax: { kind: s.tx.kind, rate: s.tx.rate || 0, tax: s.tx.tax || 0, base: s.tx.base || 0, year: s.tx.year },
    plan: { qty: s.res.qty, lossNet: p.lossNet, rewardNet: p.rewardNet, rrNet: p.rrNet, breakeven: p.breakeven, notional: p.notional }, rules: { stopK: effCfg(r).stopK, tpK: effCfg(r).tpK, minRR: effCfg(r).minRR }, levels: s.levels,
  };
}

function fix(btn) {
  const r = current, s = calcState; if (!s || !s.res.ok) return;
  if (armed !== s) {
    armed = s; btn.textContent = 'Подтвердите: стоп, цель и объём будут зафиксированы';
    setTimeout(() => { if (armed === s && $('tpFix')) { armed = null; $('tpFix').textContent = 'Зафиксировать в журнале'; } }, 8000);
    return;
  }
  const p = s.res.p, crypto = r.market === 'crypto', cfg = effCfg(r);
  const handNote = s.levels.edited ? ` Стоп и тейк заданы вручную: стоп ${px(p.stop)} (рекомендация ${px(s.levels.reco.stop)}), тейк ${px(p.tp)} (рекомендация ${px(s.levels.reco.tp)}).` : '';
  const prof = profileFor(loadOverrides(localStorage), r.market, r.horizon), setup = setupFromResult(r, prof, !!diffOverride(r.market, r.horizon, prof));
  const rec = journal.add({
    market: crypto ? 'crypto' : 'stocks', symbol: r.id, dir: r.dir, price: r.price, stop: p.stop, tp: p.tp, qty: s.res.qty, equity: s.equity, riskPct: s.riskPct,
    lev: s.lev, inst: 'spot', exchange: crypto ? s.fee.venue : undefined, broker: crypto ? undefined : s.fee.venue, ord: crypto ? s.fee.ord : undefined, feeRate: s.fee.rate,
    horizon: r.horizon, source: 'og', consensus: r.consensus, lights: { ...r.lights, overall: 'green' },
    nights: s.nights, carryPerNight: s.res.carryInfo && s.res.carryInfo.known ? s.res.carryInfo.perNight : 0,
    plan: { feesAtTp: p.feesAtTp, feesAtStop: p.feesAtStop, rrNet: p.rrNet, rewardNet: p.rewardNet, lossNet: p.lossNet, breakeven: p.breakeven, notional: p.notional, margin: p.margin, carry: p.carry, taxAtTp: s.tx.tax || 0, taxRate: s.tx.rate || 0 },
    reco: recoSnapshot(r, s),
    levels: s.levels,
    setup,
    planNote: `Общий анализ, ${cfg.label.toLowerCase()}. Стоп ${cfg.stopK}×ATR, цель ${cfg.tpK}×ATR, прибыль к риску после комиссий ${nf(p.rrNet, 2)}. Комиссия ${esc(s.fee.label)}.${s.res.carryInfo && s.res.carryInfo.known && s.res.carryInfo.nights > 0 ? ' Перенос ' + s.res.carryInfo.nights + ' ноч., около ' + nf(s.res.carryInfo.total) + ' ₽.' : ''}${s.tx.kind === 'ndfl' ? ' НДФЛ при цели около ' + nf(s.tx.tax) + ' ₽ (ставка ' + nf(s.tx.rate * 100, 1) + ' %).' : ''} Вердикт приложения: ${s.verdict.title}.${handNote}`,
    locked: true,
  });
  armed = null;
  const tbl = $('jTbl'); if (tbl) journal.render(tbl);
  $('tpOut').innerHTML = `<p class="good"><b>Сделка записана в журнал и зафиксирована</b> (${esc(r.name)}, ${r.dir === 'long' ? 'Long' : 'Short'}, объём ${nf(s.res.qty, 8)}, стоп ${px(p.stop)}, цель ${px(p.tp)}). Вместе с ней сохранена рекомендация приложения и все условия входа (тариф, перенос, налог, светофор индикаторов): позже по ним можно сверить, что советовало приложение и чем всё закончилось. В журнале рядом с активом стоит значок 🔒; если параметры изменят, он сменится на «изменено». Закрывайте сделку через журнал, цену выхода можно будет проверить.</p><p class="hint">Приложение само не отправляет заявки брокеру: сделку нужно открыть у брокера вручную по этим параметрам.</p>`;
  void rec;
}

async function mount(card) {
  await loadFees();
  if (!current || card.querySelector('#tpBox')) return;
  card.insertAdjacentHTML('beforeend', formHtml(current));
  const b = $('tpCalc'); if (b) b.onclick = calc;
  const sel = $('tpBr'); if (sel) { sel.onchange = refreshBroker; refreshBroker(); }
  const lv = $('tpLev');
  if (lv) lv.onchange = () => {
    const l = parseFloat(lv.value) || 1, info = $('tpLevInfo'), box = $('tpNightsBox');
    if (info) info.textContent = borrowNote(l, current.market === 'crypto');
    if (box && current.dir !== 'short') box.style.display = l > 1 ? '' : 'none';
  };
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
