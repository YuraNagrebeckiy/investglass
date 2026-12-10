// Форма закрытия сделки вместо системного окошка «Цена выхода?». Перехватывает кнопки закрытия в таблице журнала
// и в окнах записи, предлагает цену по тейку, стопу, рынку или свою, показывает результат до записи и предупреждает об ошибках.
// Для уже закрытых сделок добавляет правку цены выхода.
import * as journal from './journal.js';
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { exitChoices, checkExit } from './closecheck.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const sg = (x, d = 2) => (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d);

async function lastPrice(rec) {
  try {
    const src = rec.market === 'crypto' ? okx : moex;
    const cs = await Promise.race([src.candles(rec.symbol, '1h'), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]);
    return cs && cs.length ? cs[cs.length - 1].c : null;
  } catch { return null; }
}

function recFromSheet(t) {
  const sh = t.closest('#jvSheet,#jSheet');
  if (!sh) return null;
  const txt = sh.textContent;
  return journal.all().find((r) => r.status === 'open' && txt.includes(String(r.ts).slice(0, 16).replace('T', ' ')) && txt.includes(r.symbol)) || null;
}

function finish() {
  ['jvSheet', 'jSheet'].forEach((id) => { const s = $(id); if (s) s.hidden = true; });
  const tbl = $('jTbl'); if (tbl) journal.render(tbl);
}

function openForm(rec, mode) {
  const old = $('cfOv'); if (old) old.remove();
  const edit = mode === 'edit', cur = journal.currencyOf(rec);
  const ov = document.createElement('div');
  ov.id = 'cfOv';
  ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:12px';
  ov.innerHTML = `<div style="background:var(--bg,#fff);color:var(--txt,#111);border-radius:18px;padding:16px;max-width:460px;width:100%;max-height:92vh;overflow:auto;box-shadow:0 10px 40px rgba(0,0,0,.4)">
  <h3 style="margin:0 0 4px">${edit ? 'Исправить цену выхода' : 'Закрыть позицию'}: ${esc(rec.symbol)}</h3>
  <p class="hint" style="margin:0 0 10px">${rec.dir === 'short' ? 'Short' : 'Long'} · вход ${esc(rec.price)} · стоп ${esc(rec.stop)} · тейк ${esc(rec.tp)} · объём ${esc(rec.qty)}</p>
  <div id="cfCh"></div>
  <label style="display:block;margin:8px 0">Цена выхода<input id="cfPx" type="number" step="any" style="width:100%" value="${edit && rec.exit ? esc(rec.exit) : ''}"></label>
  <label style="display:block;margin:8px 0">Заметка (что сработало, что нет)<textarea id="cfNote" rows="2" style="width:100%">${edit ? esc(rec.exitNote || '') : ''}</textarea></label>
  <div id="cfRes" class="hint" style="margin:8px 0"></div>
  <div id="cfWarn" style="color:var(--bad,#A94841);font-size:13px"></div>
  <label id="cfOkW" style="display:none;margin:6px 0;font-size:13px"><input type="checkbox" id="cfOk"> Я проверил цену выхода и хочу сохранить как есть</label>
  <div class="row" style="display:flex;gap:8px;margin-top:10px"><button class="btn sm" id="cfSave">${edit ? 'Сохранить исправление' : 'Закрыть сделку'}</button><button class="btn sm ghost" id="cfCancel">Отмена</button></div></div>`;
  document.body.appendChild(ov);
  let choices = exitChoices(rec, null), picked = edit ? 'own' : null;
  const drawChoices = () => {
    $('cfCh').innerHTML = choices.map((c) => `<label style="display:block;margin:4px 0"><input type="radio" name="cfC" value="${c.id}"${c.id === picked ? ' checked' : ''}> ${esc(c.label)}${c.price != null ? ' · ' + esc(c.price) : ''}</label>`).join('');
  };
  const refresh = () => {
    const p = parseFloat($('cfPx').value), note = $('cfNote').value, chk = checkExit(rec, p, note);
    const res = !chk.error ? journal.resultOf(rec, p, Date.now()) : null;
    $('cfRes').textContent = chk.error || (res ? `Результат с комиссиями: ${sg(res.net)} ${cur}${res.pctEquity != null ? ' (' + sg(res.pctEquity) + ' % капитала)' : ''}.` : 'Результат посчитать нельзя: нет объёма или капитала в записи.');
    $('cfWarn').innerHTML = chk.warns.map((w) => '⚠ ' + esc(w)).join('<br>');
    $('cfOkW').style.display = chk.warns.length ? 'block' : 'none';
    if (!chk.warns.length) $('cfOk').checked = false;
  };
  drawChoices(); refresh();
  $('cfCh').onchange = (e) => {
    const c = choices.find((x) => x.id === e.target.value); picked = c ? c.id : null;
    if (c && c.price != null) $('cfPx').value = c.price;
    refresh();
  };
  $('cfPx').addEventListener('input', () => { picked = 'own'; const o = ov.querySelector('input[value="own"]'); if (o) o.checked = true; refresh(); });
  $('cfNote').addEventListener('input', refresh);
  $('cfCancel').onclick = () => ov.remove();
  $('cfSave').onclick = () => {
    const p = parseFloat($('cfPx').value), note = $('cfNote').value, chk = checkExit(rec, p, note);
    if (chk.error) { $('cfRes').textContent = chk.error; return; }
    if (chk.warns.length && !$('cfOk').checked) { $('cfWarn').innerHTML += '<br>Отметьте галочку ниже или поправьте цену.'; return; }
    if (edit) journal.fixExit(rec.id, p, note); else journal.close(rec.id, p, note, null);
    ov.remove(); finish();
  };
  lastPrice(rec).then((last) => {
    if (!$('cfOv')) return;
    choices = exitChoices(rec, last); drawChoices();
    if (!edit && !$('cfPx').value && last) { $('cfPx').value = ''; }
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('#jvClose,#jwClose,[data-close],[data-fixexit]') : null;
    if (!t) return;
    e.preventDefault(); e.stopImmediatePropagation();
    let rec = null, mode = 'close';
    if (t.dataset.fixexit) { rec = journal.all().find((r) => String(r.id) === t.dataset.fixexit); mode = 'edit'; }
    else if (t.dataset.close) rec = journal.all().find((r) => String(r.id) === t.dataset.close);
    else rec = recFromSheet(t);
    if (rec) openForm(rec, mode);
  }, true);
}
