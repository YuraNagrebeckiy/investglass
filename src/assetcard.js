// Полная карточка актива из результата «Общего анализа»: название и отрасль, чем занимается и от чего зависит цена,
// технический, свечной и фундаментальный анализ с рекомендацией по каждому, связанные активы, риски и итоговая картина.
// Подключается поверх таблицы результатов: клик по строке в #ogT открывает карточку в блоке #ogD.
import * as moex from './data/moex.js';
import { getJson } from './data/net.js';
import { describe } from './descdata.js';
import { lastRun } from './engine/scan.js';
import { divStats, fundChecks } from './engine/fund.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (Number.isFinite(+x) ? (Math.abs(x) >= 100 ? nf(x, 2) : Math.abs(x) >= 1 ? nf(x, 4) : (+x).toPrecision(4).replace('.', ',')) : '—');
const MARKET_BY_LABEL = { 'Крипта': 'crypto', 'Акция': 'stock', 'Фонд': 'fund', 'Металл': 'metal', 'Валюта': 'fx' };
const TAG = { g: ['Зелёный', 'g'], y: ['Жёлтый', 'y'], r: ['Красный', 'r'], n: ['Нет данных', 'y'] };
const ISS = 'https://iss.moex.com/iss';

const FX = {
  USD: { s: 'Валюта', t: 'Курс доллара США к рублю на Московской бирже.', d: ['Ключевая ставка Банка России и ставка ФРС США: разница ставок влияет на спрос на валюту.', 'Цены на нефть и другое сырьё: высокие цены увеличивают приток валюты в страну и укрепляют рубль.', 'Платёжный баланс, валютная выручка экспортёров и их продажи на рынке.', 'Санкции и ограничения на расчёты, действия регулятора.'], n: ['Решения Банка России по ставке и валютным операциям.', 'Данные по нефти, экспорту, санкционные новости.'], w: [['EURRUB', 'второй по значению курс'], ['CNYRUB', 'юань, основной расчётный курс'], ['IMOEX', 'индекс рынка акций, чувствителен к курсу']], r: 'Курс может резко меняться на новостях и решениях регулятора. Результат считается в рублях.' },
  EUR: { s: 'Валюта', t: 'Курс евро к рублю на Московской бирже.', d: ['Ключевая ставка Банка России и Европейского центробанка.', 'Курс евро к доллару на мировом рынке.', 'Цены на энергоносители и торговый баланс с еврозоной.', 'Санкции и ограничения на расчёты.'], n: ['Решения ЕЦБ и Банка России.', 'Данные по инфляции и росту в еврозоне.'], w: [['USDRUB', 'доллар к рублю'], ['CNYRUB', 'юань к рублю']], r: 'Кроме курса рубля влияет курс евро к доллару. Возможны резкие движения на новостях.' },
  CNY: { s: 'Валюта', t: 'Курс китайского юаня к рублю на Московской бирже.', d: ['Объём торговли России и Китая и расчёты в юанях.', 'Ключевая ставка Банка России и политика Народного банка Китая.', 'Цены на нефть и сырьё, в юанях и долларах.', 'Санкционные ограничения на платежи.'], n: ['Данные по торговле с Китаем и решения регуляторов.'], w: [['USDRUB', 'доллар к рублю'], ['EURRUB', 'евро к рублю']], r: 'Ликвидность юаня на бирже зависит от платёжных ограничений: бывают скачки и расширенный спред.' },
};

function describeAsset(r) {
  if (r.market === 'fx') { const f = FX[r.id.slice(0, 3)]; return f ? { sector: f.s, tagline: f.t, summary: '', d: f.d, n: f.n, w: f.w, r: f.r, names: { name: r.name, code: r.id } } : null; }
  if (r.market === 'crypto') return describe({ id: r.id, name: r.name }, { market: 'crypto' });
  const a = moex.registry.get(r.id) || { id: r.id, name: r.name };
  return describe(a, { market: 'stocks', kind: r.market });
}

async function loadDividends(id) {
  const js = await getJson(`${ISS}/securities/${encodeURIComponent(id)}/dividends.json?iss.meta=off`, { validate: (j) => j && typeof j === 'object' });
  const t = js.dividends; if (!t) return [];
  return t.data.map((row) => Object.fromEntries(t.columns.map((c, i) => [c, row[i]])));
}
async function loadFundamentals(id) {
  const j = await fetch('data/fundamentals.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return j && j.items && j.items[id] ? { ...j.items[id], source: j.source, updated: j.updated } : null;
}

function techBlock(r) {
  const rows = Object.entries(r.detail).map(([tf, l]) => `<tr><td>${esc(tf)}</td><td><i class="dot ${esc(l.macd)}"></i></td><td><i class="dot ${esc(l.ema)}"></i></td><td><i class="dot ${esc(l.rsi)}"></i></td><td>${nf(l.rsiValue, 0)}</td></tr>`).join('');
  const side = r.dir === 'long' ? 'покупку (Long)' : 'продажу в short';
  return `<h3>Технический анализ</h3><div class="scroll"><table><tr><th>Таймфрейм</th><th>MACD</th><th>EMA</th><th>RSI</th><th>RSI, знач.</th></tr>${rows}</table></div>
  <p><b>Рекомендация:</b> индикаторы согласны на ${r.tfs.length} таймфреймах (согласие ${nf(r.consensus * 100, 0)} %), общий сигнал на ${side}. Ориентиры: вход около ${px(r.price)}, стоп ${px(r.stop)}, цель ${px(r.tp)}, прибыль к риску после комиссий ${nf(r.rr, 2)}. Типичный размах цены (ATR) ${nf(r.atrPct, 2)} % за свечу ${esc(r.mainTf)}.${r.needMargin ? ' Short по этому активу требует маржинальной торговли у брокера.' : ''}</p>`;
}

async function candleBlock(r) {
  let list = [];
  try { const m = await import('./candles.js'); const cs = r.main.map((c) => ({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c })); if (m.scan && cs.length > 8) list = m.scan(cs).map((x) => ({ ...x, ago: cs.length - 1 - x.i })); } catch { /* без свечных фигур */ }
  const want = r.dir === 'long' ? 'bull' : 'bear', against = r.dir === 'long' ? 'bear' : 'bull';
  const pro = list.filter((x) => x.bias === want), con = list.filter((x) => x.bias === against);
  const status = con.some((x) => x.ago <= 1) ? 'r' : pro.length ? 'g' : 'y';
  const items = list.length ? `<ul>${list.map((x) => `<li><b>${esc(x.name)}</b> (${x.ago === 0 ? 'последняя свеча' : x.ago + ' св. назад'}, ${x.bias === 'bull' ? 'бычья' : x.bias === 'bear' ? 'медвежья' : 'нейтральная'}). ${esc(x.why)} <i>Что делать: ${esc(x.rec)}</i></li>`).join('')}</ul>` : '<p>На последних свечах выраженных фигур нет.</p>';
  const rec = status === 'g' ? 'Свечи подтверждают направление сделки.' : status === 'r' ? 'Свечи показывают фигуру против сделки на последних свечах: разумно дождаться подтверждения или уменьшить объём.' : 'Свечи ничего не подтверждают и не отменяют: решение держится на индикаторах.';
  return { status, html: `<h3>Свечной анализ (${esc(r.mainTf)})</h3>${items}<p><b>Рекомендация:</b> ${rec}</p>` };
}

async function fundBlock(r) {
  if (r.market !== 'stock') {
    const why = { crypto: 'Для криптоактивов нет отчётности эмитента. Ориентиром служат отрасль, зависимости цены и новости (блоки выше).', fund: 'Фонд повторяет состав активов. Ориентиром служат отрасль и зависимости цены (блоки выше), а также комиссия и состав фонда на сайте управляющей компании.', metal: 'У металла нет отчётности. Ориентиром служат мировая цена, курс доллара и ставки (блоки выше).', fx: 'У валюты нет отчётности. Ориентиром служат ставки, цены на нефть и платёжный баланс (блоки выше).' }[r.market];
    return { status: 'n', html: `<h3>Фундаментальный анализ</h3><p>${esc(why)}</p>` };
  }
  let div = null, f = null, err = '';
  try { div = divStats(await loadDividends(r.id), r.price); } catch (e) { err = e.message; }
  f = await loadFundamentals(r.id);
  const res = fundChecks(f, div);
  const dv = div ? `<p>Дивиденды (Мосбиржа): выплат за 5 лет в ${div.years} годах${div.last ? ', последняя отсечка ' + new Date(div.last.t).toLocaleDateString('ru-RU') + ' (' + nf(div.last.v, 2) + ' ₽)' : ''}${div.next ? '; ближайшая отсечка ' + new Date(div.next.t).toLocaleDateString('ru-RU') + ' (' + nf(div.next.v, 2) + ' ₽): цена обычно снижается на размер дивиденда' : ''}.</p>` : `<p class="hint">Дивиденды с Мосбиржи не загрузились${err ? ': ' + esc(err) : ''}.</p>`;
  const list = res.checks.length ? `<ul>${res.checks.map((c) => `<li><i class="dot ${c.status === 'g' ? 'green' : c.status === 'r' ? 'red' : 'yellow'}"></i> <b>${esc(c.name)}:</b> ${esc(c.text)}</li>`).join('')}</ul>` : '';
  const stale = f && f.published && Date.now() - Date.parse(f.published) > 135 * 864e5;
  const links = f && Array.isArray(f.sources) ? f.sources.filter((s) => /^https:\/\//.test(s.url)).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`).join('; ') : '';
  const notes = f && f.notes ? `<p>${esc(f.notes)}</p>` : '';
  const src = f ? `${notes}<p class="hint">Показатели внесены вручную ${esc(f.updated || '—')}${f.period ? ', отчёт: ' + esc(f.period) : ''}${f.published ? ', опубликован ' + esc(f.published) : ''}${stale ? '. Отчёту больше 4,5 месяцев: мог выйти новый' : ''}.${links ? ' Источники: ' + links + '.' : ''} Проверьте цифры по отчёту компании.</p>` : '<p class="hint">Показателей отчётности (P/E, долг, выручка) для этой бумаги в файле данных пока нет, оценка построена только по дивидендам.</p>';
  const rec = { g: 'Фундаментальные показатели скорее поддерживают покупку.', y: 'Фундаментальная картина смешанная: она не мешает сделке, но и не усиливает её.', r: 'Фундаментальные показатели скорее против покупки: возможны ограничения по объёму и более короткий срок.', n: 'Данных для оценки недостаточно.' }[res.verdict];
  return { status: res.verdict, html: `<h3>Фундаментальный анализ</h3>${dv}${list}${src}<p><b>Рекомендация:</b> ${rec}</p>` };
}

export async function cardHtml(r) {
  const d = describeAsset(r);
  const [cd, fd] = await Promise.all([candleBlock(r), fundBlock(r)]);
  const names = d ? d.names : { name: r.name, code: r.id };
  const head = `<h2 style="margin:8px 0 2px">${esc(names.full && names.full !== names.name ? names.full : names.name)}</h2><p class="hint" style="margin:0 0 6px">Код ${esc(names.code || r.id)} · ${d ? esc(d.sector) : esc(r.market)} · ${r.dir === 'long' ? 'Long' : 'Short'}</p>${d ? `<p>${esc(d.tagline)}${d.summary ? ' ' + esc(d.summary) : ''}</p>` : ''}`;
  const about = d ? `<h3>От чего зависит цена</h3><ul>${d.d.map((t) => `<li>${esc(t)}</li>`).join('')}</ul><h3>Новостные причины роста и падения</h3><ul>${d.n.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>${d.w && d.w.length ? `<h3>Что отслеживать рядом</h3><p>${d.w.map(([id, why]) => `<b>${esc(id)}</b> (${esc(why)})`).join('; ')}.</p>` : ''}` : '';
  const risks = d ? `<h3>Риски</h3><p>${esc(d.r)}</p>` : '';
  const votes = [['Технический анализ', 'g'], ['Свечной анализ', cd.status], ['Фундаментальный анализ', fd.status]];
  const pro = votes.filter((v) => v[1] === 'g').length, con = votes.filter((v) => v[1] === 'r').length;
  const sum = `<h3>Итоговая картина</h3><ul>${votes.map(([n, s]) => `<li>${esc(n)}: ${s === 'g' ? 'за сделку' : s === 'r' ? 'против' : s === 'n' ? 'нет данных' : 'нейтрально'}</li>`).join('')}</ul><p>«За»: ${pro}, «против»: ${con}. ${con ? 'Есть аргументы против: перед входом взвесьте их.' : 'Явных аргументов против нет, но риск остаётся: нужен стоп.'} Решение принимаете вы. Расчёт на вашу сумму и запись в журнал — в блоке ниже.</p><p class="hint">Справка и расчёты по правилам, не гарантия прибыли и не инвестиционная рекомендация. Новости по бумаге и актуальную отчётность проверьте отдельно.</p>`;
  return `<div class="card-og">${head}${about}${techBlock(r)}${cd.html}${fd.html}${risks}${sum}</div>`;
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', async (e) => {
    const tr = e.target && e.target.closest ? e.target.closest('#ogT tr[data-i]') : null;
    if (!tr) return;
    e.stopImmediatePropagation();
    const name = tr.children[0].textContent.trim(), market = MARKET_BY_LABEL[tr.children[1].textContent.trim()], dir = tr.children[2].textContent.trim().startsWith('Long') ? 'long' : 'short';
    const r = lastRun.results.find((x) => x.name === name && x.market === market && x.dir === dir), box = $('ogD');
    if (!box || !r) return;
    box.innerHTML = '<p class="hint">Собираю карточку…</p>';
    try { box.innerHTML = await cardHtml(r); box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (err) { box.innerHTML = '<p class="hint">Не удалось собрать карточку: ' + esc(err.message) + '</p>'; }
  }, true);
}
