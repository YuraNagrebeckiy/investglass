// Карточка «Рекомендация и ваш вход» на вкладке «Журнал»: чем заканчивались сделки с рекомендованными уровнями и со своими, и как показатели вели себя на выходе.
import * as journal from './journal.js';
import { compareReport } from './engine/levelsreport.js';

const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const COLOR = { green: 'зелёный', yellow: 'жёлтый', red: 'красный' }, IND = { macd: 'MACD', ema: 'EMA', rsi: 'RSI' };
const cells = (s) => `<td>${s.n}</td><td>${s.winRate == null ? '—' : nf(s.winRate * 100, 0) + ' %'}</td><td>${nf(s.avgR, 2)}</td><td>${s.n === 0 ? '—' : s.reliable ? 'можно сравнивать' : 'мало сделок'}</td>`;

export function levelsHtml(records) {
  const r = compareReport(records);
  if (!r.total) return '<p class="hint">Закрытых сделок пока нет. Отчёт появится после первой закрытой сделки.</p>';
  const head = '<tr><th>Группа</th><th>Сделок</th><th>Прибыльных</th><th>Средний результат, R</th><th>Выборка</th></tr>';
  const a = [['Уровни как рекомендовало приложение', r.kept], ['Свои стоп и тейк', r.edited], ['из них стоп дальше рекомендованного', r.widerStop]].map(([t, s]) => `<tr><td>${t}</td>${cells(s)}</tr>`).join('');
  const b = Object.entries(r.lights).flatMap(([k, v]) => Object.entries(v).filter(([, s]) => s.n).map(([c, s]) => `<tr><td>${IND[k]} на выходе: ${COLOR[c]}</td>${cells(s)}</tr>`)).join('');
  const c = [['Цвет индикаторов за сделку менялся', r.flipped], ['Цвет не менялся', r.notFlipped]].map(([t, s]) => `<tr><td>${t}</td>${cells(s)}</tr>`).join('');
  return `<p class="hint">Сделок с записанными уровнями: ${r.withLevels} из ${r.total}. Снимков показателей на выходе: ${r.snapshots}.</p>
  <div class="scroll"><table>${head}${a}</table></div>
  ${r.snapshots ? `<div class="scroll"><table>${head}${b}${c}</table></div>` : '<p class="hint">Снимки показателей на выходе появятся в фоне через несколько секунд после закрытия сделки.</p>'}
  <p class="hint">R: +1 это прибыль, равная начальному риску. Группы меньше 10 сделок для выводов малы. Отчёт описывает прошлые сделки и не обещает будущего результата.</p>`;
}

if (typeof document !== 'undefined') {
  let tries = 0;
  const mount = () => {
    const sec = document.getElementById('journal');
    if (!sec) { if (tries++ < 100) setTimeout(mount, 200); return; }
    if (document.getElementById('jLv')) return;
    const card = document.createElement('div'); card.id = 'jLv'; card.className = 'card glass';
    card.innerHTML = '<h2>Рекомендация и ваш вход</h2><p class="hint">Журнал хранит идею приложения (рекомендованные стоп и тейк, светофор на входе) отдельно от ваших уровней и показатели на выходе. Здесь видно, что приносили ваши правки и как вели себя индикаторы.</p><button class="btn sm" id="jLvShow">Показать</button><div id="jLvOut"></div>';
    sec.appendChild(card);
    document.getElementById('jLvShow').onclick = () => { document.getElementById('jLvOut').innerHTML = levelsHtml(journal.all()); };
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
}
