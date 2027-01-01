// Подключает проверку связи, кнопки «Фонды MOEX» и «Металлы» в разделе анализа, карточку актива, точку входа на графике и пометку об источнике данных.
// Дополнительные модули грузятся по очереди с паузами (не все сразу), чтобы телефон не перегружался при открытии страницы.
// Облегчённый режим: адрес с ?safe=1 или автоматически, если страница перезапускалась 3 раза за 5 минут (lifelog.js): грузится только основное. Отключить модули вручную: ?off=autopanel,netcheck
import './alertfix.js';
import './overview.js';
import { loopGuard, startCount } from './lifelog.js';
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

const q = new URLSearchParams(location.search);
const OFF = new Set((q.get('off') || '').split(',').filter(Boolean));
const SAFE = q.has('safe') || loopGuard;
// Порядок загрузки: сначала то, что нужно сразу, потом остальное. В облегчённом режиме дополнительные модули не грузятся.
const MODULES = ['closeform', 'stopmove', 'scanpersist', 'autoscan', 'cabinet', 'cabjournal', 'cabauto', 'jauto', 'cabpnl', 'fxtrade', 'jsync', 'wakelock', 'cryptotop', 'netcheck', 'bonds2', 'bondexport', 'equity', 'buy', 'tradeplan', 'tickernews', 'reportalert',
  'cardcharts', 'chartlegend', 'assetcard', 'entrymark', 'desc', 'profilepanel', 'journalreport', 'planlevels', 'entryplan', 'ideadrag', 'exitsnap', 'levelsrep',
  'indlessons', 'assetpro', 'horizonview', 'autorecover', 'autopanel', 'autokeep', 'reservepick', 'autohelp', 'autodiag', 'newsai', 'tgnotify', 'tgideas', 'tiersrun'];
const idle = () => new Promise((r) => (window.requestIdleCallback ? window.requestIdleCallback(() => r(), { timeout: 400 }) : setTimeout(r, 40)));

function safeBanner() {
  const main = document.querySelector('main');
  if (!main || $('safeBanner')) return;
  const d = document.createElement('div');
  d.id = 'safeBanner'; d.className = 'note';
  d.innerHTML = `<p><b>Облегчённый режим.</b> ${loopGuard ? `Страница перезапускалась ${startCount} раз за последние 5 минут, поэтому дополнительные модули и автоторговля не загружены, чтобы приложение открылось.` : 'Дополнительные модули не загружены (адрес с ?safe=1).'} Основные вкладки и «Общий анализ» работают.</p><div class="row"><button class="btn sm" id="sfAll">Загрузить всё</button></div>`;
  main.prepend(d);
  $('sfAll').onclick = () => { try { localStorage.removeItem('ig_starts'); } catch { /* нет доступа */ } location.replace(location.pathname); };
}

(async () => {
  if (SAFE) { safeBanner(); return; }
  for (const name of MODULES) {
    if (OFF.has(name)) continue;
    try { await import(`./${name}.js`); } catch (e) { console.warn(name + '.js', e); }
    await idle();
  }
})();
