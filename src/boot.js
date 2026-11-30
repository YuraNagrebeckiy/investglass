// Подключает проверку связи, кнопку «Фонды MOEX» в разделе анализа и пометку об источнике данных.
import './netcheck.js';
import { setMode, usedSnapshot } from './data/moex.js';
import * as okx from './data/okx.js';

const $ = (id) => document.getElementById(id);
const fmt = (s) => { const d = new Date(s); return Number.isNaN(+d) ? '' : d.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }); };

function fundsButton() {
  const m = $('mkt');
  if (!m || m.querySelector('[data-funds]')) return;
  const b = document.createElement('button');
  b.dataset.m = 'stocks'; b.dataset.funds = '1'; b.textContent = 'Фонды MOEX';
  m.appendChild(b);
  m.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('button');
    if (!t) return;
    setMode(t.dataset.funds ? 'funds' : 'stocks');
    const lv = $('lvBox'); if (lv && t.dataset.funds) setTimeout(() => { lv.hidden = true; }, 0);
  });
}

function sourceNote() {
  const prog = $('prog');
  if (!prog) return;
  new MutationObserver(() => {
    const t = prog.textContent;
    if (/^Загружаю список/.test(t)) { usedSnapshot.sheet = false; okx.state.sheet = false; okx.state.binance = false; return; }
    if (!/^Готово/.test(t) || /сохранённой копии|с Binance/.test(t)) return;
    const on = document.querySelector('#mkt .on'), crypto = on && on.dataset.m === 'crypto';
    if (crypto && okx.state.sheet) prog.textContent = t + ' Данные из сохранённой копии (OKX и Binance недоступны), обновлено ' + fmt(okx.state.updated) + '.';
    else if (crypto && okx.state.binance) prog.textContent = t + ' Цены с Binance: OKX с этой сети недоступен, значения немного отличаются от OKX. Онлайн-поток недоступен.';
    else if (!crypto && usedSnapshot.sheet) prog.textContent = t + ' Данные из сохранённой копии (Мосбиржа напрямую недоступна), обновлено ' + fmt(usedSnapshot.updated) + '.';
  }).observe(prog, { childList: true, characterData: true, subtree: true });
}

fundsButton();
sourceNote();
