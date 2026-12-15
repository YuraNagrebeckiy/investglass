// Подключает проверку связи, кнопки «Фонды MOEX» и «Металлы» в разделе анализа, карточку актива, точку входа на графике и пометку об источнике данных.
import './alertfix.js';
import './closeform.js';
import './stopmove.js';
import './overview.js';
import './autoscan.js';
import './cabinet.js';
import './fxtrade.js';
import './jsync.js';
import './bonds2.js';
import './equity.js';
import './buy.js';
import './tradeplan.js';
import './tickernews.js';
import './reportalert.js';
import './cardcharts.js';
import './chartlegend.js';
import './assetcard.js';
import './entrymark.js';
import './netcheck.js';
import './desc.js';
import './profilepanel.js';
import './journalreport.js';
import './planlevels.js';
import './entryplan.js';
import './ideadrag.js';
import './exitsnap.js';
import './levelsrep.js';
import { setMode, usedSnapshot } from './data/moex.js';
import * as okx from './data/okx.js';

const $ = (id) => document.getElementById(id);
const fmt = (s) => { const d = new Date(s); return Number.isNaN(+d) ? '' : d.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }); };

function modeButtons() {
  const m = $('mkt');
  if (!m || m.querySelector('[data-kind]')) return;
  for (const [kind, title] of [['funds', 'Фонды MOEX'], ['metals', 'Металлы']]) {
    const b = document.createElement('button');
    b.dataset.m = 'stocks'; b.dataset.kind = kind; b.textContent = title;
    m.appendChild(b);
  }
  m.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('button');
    if (!t) return;
    setMode(t.dataset.kind || 'stocks');
    const lv = $('lvBox'); if (lv && t.dataset.kind) setTimeout(() => { lv.hidden = true; }, 0);
  });
}

function sourceNote() {
  const prog = $('prog');
  if (!prog) return;
  new MutationObserver(() => {
    const t = prog.textContent;
    if (/^Загружаю список/.test(t)) { usedSnapshot.sheet = false; okx.state.sheet = false; okx.state.binance = false; okx.state.alt = ''; return; }
    if (!/^Готово/.test(t) || /сохранённой копии|с Binance|с биржи/.test(t)) return;
    const on = document.querySelector('#mkt .on'), crypto = on && on.dataset.m === 'crypto';
    if (crypto && okx.state.sheet) prog.textContent = t + ' Данные из сохранённой копии (OKX и Binance недоступны), обновлено ' + fmt(okx.state.updated) + '.';
    else if (crypto && okx.state.binance) prog.textContent = t + ' Цены с Binance: OKX с этой сети недоступен, значения немного отличаются от OKX. Онлайн-поток недоступен.';
    else if (crypto && okx.state.alt) prog.textContent = t + ' Цены с биржи ' + okx.state.alt + ': OKX и Binance недоступны, значения немного отличаются от OKX. Онлайн-поток недоступен.';
    else if (!crypto && usedSnapshot.sheet) prog.textContent = t + ' Данные из сохранённой копии (Мосбиржа напрямую недоступна), обновлено ' + fmt(usedSnapshot.updated) + '.';
  }).observe(prog, { childList: true, characterData: true, subtree: true });
}

modeButtons();
sourceNote();
// Новые модули подключаются отдельно: если какой-то из них не загрузится, остальное приложение продолжит работать.
import('./indlessons.js').catch((e) => console.warn('indlessons.js', e));
import('./assetpro.js').catch((e) => console.warn('assetpro.js', e));
import('./horizonview.js').catch((e) => console.warn('horizonview.js', e));
import('./scanpersist.js').catch((e) => console.warn('scanpersist.js', e));
import('./wakelock.js').catch((e) => console.warn('wakelock.js', e));
import('./autotradeui.js').catch((e) => console.warn('autotradeui.js', e));
import('./autologview.js').catch((e) => console.warn('autologview.js', e));
import('./cryptotop.js').catch((e) => console.warn('cryptotop.js', e));
