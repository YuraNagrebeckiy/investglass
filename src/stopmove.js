// Ручное движение стопа и тейка у открытой сделки. Два пути: потянуть линию стопа или тейка на графике актива либо нажать «Стоп/тейк» в журнале.
// В обоих случаях открывается форма: новая цена, причина (обязательна), риск до и после, предупреждения. Каждое движение попадает в историю записи.
// Стоп против позиции (дальше от цены) считается нарушением плана: его можно записать только после явного подтверждения, и он помечается в журнале.
import * as journal from './journal.js';
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { assetKey } from './draw.js';
import { openPositions } from './entrylines.js';
import { checkMove, riskNow, initialLevels, reasonCheck, REASONS, KINDS } from './engine/moves.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const px = (x) => (Number.isFinite(+x) ? String(+(+x).toPrecision(7)) : '');

async function lastPrice(rec) {
  try {
    const src = rec.market === 'crypto' ? okx : moex;
    const cs = await Promise.race([src.candles(rec.symbol, '1h'), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]);
    return cs && cs.length ? cs[cs.length - 1].c : null;
  } catch { return null; }
}

function historyHtml(rec) {
  const m = rec.moves || [];
  if (!m.length) return '<p class="hint">Движений ещё не было. Начальные уровни остаются в записи, пока вы их не меняете.</p>';
  return `<div class="scroll"><table><tr><th>Время</th><th>Что</th><th>Было → стало</th><th>Цена рынка</th><th>Причина</th></tr>${m.map((x) => `<tr><td>${esc(String(x.ts).slice(5, 16).replace('T', ' '))}</td><td>${esc(KINDS[x.kind] || x.kind)}${x.violation ? ' <span class="bad" title="Нарушение плана">⚠</span>' : ''}</td><td>${esc(x.from)} → ${esc(x.to)}</td><td>${x.market ? esc(x.market) : '—'}</td><td>${esc(x.reason)}</td></tr>`).join('')}</table></div>`;
}

// preset: { stop?: цена, tp?: цена } из перетаскивания на графике.
export function openMoveForm(rec, preset = {}) {
  const old = $('mvOv'); if (old) old.remove();
  const cur = journal.currencyOf(rec), ini = initialLevels(rec);
  const ov = document.createElement('div');
  ov.id = 'mvOv';
  ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:12px';
  const reasons = REASONS.map((r) => `<option value="${r.id}">${esc(r.text)}</option>`).join('');
  ov.innerHTML = `<div style="background:var(--bg,#fff);color:var(--txt,#111);border-radius:18px;padding:16px;max-width:520px;width:100%;max-height:92vh;overflow:auto;box-shadow:0 10px 40px rgba(0,0,0,.4)">
  <h3 style="margin:0 0 4px">Двигать стоп и тейк: ${esc(rec.symbol)}</h3>
  <p class="hint" style="margin:0 0 10px">${rec.dir === 'short' ? 'Short' : 'Long'} · вход ${esc(rec.price)} · объём ${esc(rec.qty)}. Стоп можно подтягивать в сторону прибыли. Отодвигать его дальше от цены нельзя по плану: приложение разрешит это только с отметкой о нарушении.</p>
  <div class="scroll"><table><tr><th></th><th>Начальный</th><th>Сейчас</th><th>Новый</th></tr>
  <tr><td>Стоп</td><td>${esc(ini.stop)}</td><td>${esc(rec.stop)}</td><td><input id="mvStop" type="number" step="any" style="width:110px" value="${preset.stop != null ? esc(px(preset.stop)) : ''}"></td></tr>
  <tr><td>Тейк</td><td>${esc(ini.tp)}</td><td>${esc(rec.tp)}</td><td><input id="mvTp" type="number" step="any" style="width:110px" value="${preset.tp != null ? esc(px(preset.tp)) : ''}"></td></tr></table></div>
  <label style="display:block;margin:8px 0">Причина<select id="mvReason" style="width:100%">${reasons}</select></label>
  <label style="display:block;margin:8px 0">Пояснение (для «другой причины» обязательно)<textarea id="mvOwn" rows="2" style="width:100%"></textarea></label>
  <div id="mvRes" class="hint" style="margin:8px 0"></div>
  <div id="mvWarn" style="color:var(--bad,#A94841);font-size:13px"></div>
  <label id="mvOkW" style="display:none;margin:6px 0;font-size:13px"><input type="checkbox" id="mvOk"> Я понимаю, что это нарушение плана, и записываю его в историю</label>
  <div class="row" style="display:flex;gap:8px;margin-top:10px"><button class="btn sm" id="mvSave">Сохранить</button><button class="btn sm ghost" id="mvCancel">Отмена</button></div>
  <h4 style="margin:14px 0 4px">История движений</h4>${historyHtml(rec)}
  <p class="hint">Приложение не отправляет заявки брокеру: после сохранения передвиньте стоп и тейк у брокера вручную на те же цены. Риск в журнале считается по текущему стопу, итог в R по начальному.</p></div>`;
  document.body.appendChild(ov);
  let last = null;
  const vals = () => { const s = parseFloat($('mvStop').value), t = parseFloat($('mvTp').value); return { s: s > 0 ? s : null, t: t > 0 ? t : null }; };
  const evaluate = () => {
    const { s, t } = vals(), out = { items: [], errors: [], warns: [], violation: false };
    if (s != null) { const c = checkMove(rec, 'stop', s, { last, other: t }); out.items.push({ kind: 'stop', price: s, c }); }
    if (t != null) { const c = checkMove(rec, 'tp', t, { last, other: s }); out.items.push({ kind: 'tp', price: t, c }); }
    for (const i of out.items) { if (i.c.error) out.errors.push(`${KINDS[i.kind]}: ${i.c.error}`); i.c.warns.forEach((w) => out.warns.push(`${KINDS[i.kind]}: ${w}`)); if (i.c.violation) out.violation = true; }
    const rid = $('mvReason').value;
    for (const i of out.items) { const m = reasonCheck(i.kind, rid, i.c.dirn); if (m) out.warns.push(m); }
    return out;
  };
  const refresh = () => {
    const e = evaluate(), { s } = vals(), before = riskNow(rec), after = s != null && !e.errors.length ? riskNow(rec, s) : null;
    let t = `Риск сейчас: ${nf(before.loss)} ${cur}${before.locked > 0 ? ` (стоп уже гарантирует прибыль ${nf(before.locked)} ${cur})` : ''}.`;
    if (after) t += ` После движения: ${after.loss > 0 ? 'риск ' + nf(after.loss) + ' ' + cur : 'риска нет, стоп гарантирует прибыль ' + nf(after.locked) + ' ' + cur}.`;
    if (!e.items.length) t += ' Введите новую цену стопа или тейка.';
    $('mvRes').textContent = t;
    $('mvWarn').innerHTML = e.errors.concat(e.warns).map((w) => '⚠ ' + esc(w)).join('<br>');
    $('mvOkW').style.display = e.violation ? 'block' : 'none';
    if (!e.violation) $('mvOk').checked = false;
  };
  ['mvStop', 'mvTp', 'mvOwn'].forEach((id) => $(id).addEventListener('input', refresh));
  $('mvReason').addEventListener('change', refresh);
  const first = preset.tp != null && preset.stop == null ? 'closer' : 'trail';
  $('mvReason').value = first;
  refresh();
  $('mvCancel').onclick = () => ov.remove();
  $('mvSave').onclick = () => {
    const e = evaluate();
    if (!e.items.length) { $('mvRes').textContent = 'Введите новую цену стопа или тейка.'; return; }
    if (e.errors.length) { $('mvWarn').innerHTML = e.errors.map((w) => '⚠ ' + esc(w)).join('<br>'); return; }
    if (e.violation && !$('mvOk').checked) { $('mvWarn').innerHTML += '<br>Отметьте галочку ниже или верните стоп к безопасному уровню.'; return; }
    const opt = { reasonId: $('mvReason').value, reasonOwn: $('mvOwn').value, last };
    for (const i of e.items) {
      const r = journal.moveLevel(rec.id, i.kind, i.price, opt);
      if (!r.ok) { $('mvWarn').innerHTML = '⚠ ' + esc(r.error); return; }
    }
    ov.remove();
    const tbl = $('jTbl'); if (tbl) journal.render(tbl);
  };
  lastPrice(rec).then((p) => { if (!$('mvOv')) return; last = p; refresh(); });
}

// Перетаскивание линий стопа и тейка на графике актива. Событие ig-chart приходит из entrylayer.js при создании графика.
function attach({ el, chart, series }) {
  if (!el || el.__igMove) return; el.__igMove = true;
  const list = () => { const k = assetKey(); return k ? openPositions(journal.all(), k) : []; };
  const yOf = (e) => (e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY) - el.getBoundingClientRect().top;
  const hit = (y) => {
    for (const r of list()) for (const kind of ['stop', 'tp']) {
      const p = +r[kind]; if (!(p > 0)) continue;
      const yy = series.priceToCoordinate(p);
      if (yy != null && Math.abs(yy - y) <= 10) return { rec: r, kind, from: p };
    }
    return null;
  };
  const note = list().length ? 'Открытая позиция: потяните линию стопа или тейка на графике, чтобы передвинуть уровень (появится форма с причиной). Работает и кнопка «Стоп/тейк» в журнале.' : '';
  if (note && !$('mvHint')) el.insertAdjacentHTML('afterend', `<p class="hint" id="mvHint">${esc(note)}</p>`);
  let drag = null;
  const stopEv = (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
  const down = (e) => {
    if (e.type === 'pointerdown' && e.button > 0) return;
    const h = hit(yOf(e)); if (!h) return;
    stopEv(e);
    if (drag) return;
    if (e.type === 'pointerdown') { try { el.setPointerCapture(e.pointerId); } catch { /* захват недоступен */ } }
    drag = { ...h, to: h.from, line: series.createPriceLine({ price: h.from, color: h.kind === 'stop' ? '#A94841' : '#3F7052', lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: KINDS[h.kind] + ' (новый)' }) };
    try { chart.applyOptions({ handleScroll: false, handleScale: false }); } catch { /* параметры недоступны */ }
  };
  const move = (e) => {
    if (!drag) { if (e.type === 'pointermove' && e.pointerType === 'mouse') el.style.cursor = hit(yOf(e)) ? 'ns-resize' : ''; return; }
    stopEv(e);
    const p = series.coordinateToPrice(yOf(e));
    if (p > 0) { drag.to = p; try { drag.line.applyOptions({ price: p }); } catch { /* линия удалена */ } }
  };
  const up = (e) => {
    if (!drag) return;
    stopEv(e);
    const d = drag; drag = null;
    try { series.removePriceLine(d.line); } catch { /* уже удалена */ }
    try { chart.applyOptions({ handleScroll: true, handleScale: true }); } catch { /* параметры недоступны */ }
    if (Math.abs(d.to - d.from) > Math.abs(d.from) * 1e-6) openMoveForm(d.rec, { [d.kind]: d.to });
  };
  for (const [n, f] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['touchstart', down], ['touchmove', move], ['touchend', up]]) el.addEventListener(n, f, { capture: true, passive: false });
}

if (typeof document !== 'undefined') {
  window.addEventListener('ig-chart', (e) => { try { attach(e.detail); } catch { /* график без нужных методов */ } });
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('[data-move]') : null;
    if (!t) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const rec = journal.all().find((r) => String(r.id) === t.dataset.move && r.status === 'open');
    if (rec) openMoveForm(rec);
  }, true);
}
