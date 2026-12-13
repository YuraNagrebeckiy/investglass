// Отчёт по настройкам на вкладке «Журнал»: сводка по закрытым сделкам для каждого класса, горизонта и набора настроек, выгрузка JSON и CSV для подбора параметров.
import * as journal from './journal.js';
import { groupReport } from './engine/report.js';
import { CLASSES } from './engine/profile.js';
import { HZ } from './engine/scan.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (x, d = 2) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');

export function reportHtml(records) {
  const g = groupReport(records);
  if (!g.length) return '<p class="hint">Закрытых сделок пока нет. Отчёт появится после первой закрытой сделки: в нём сделки будут сгруппированы по классу актива, горизонту и набору настроек, с которыми актив был отобран.</p>';
  const rows = g.map((x) => `<tr><td>${esc(CLASSES[x.cls] || x.cls)}</td><td>${esc(HZ[x.horizon] ? HZ[x.horizon].label : x.horizon)}</td><td>${esc(x.label)}${x.hash !== 'none' ? ' <span class="hint">(' + esc(x.hash.slice(0, 6)) + ')</span>' : ''}</td><td>${x.n}</td><td>${nf(x.winRate * 100, 0)} %</td><td>${nf(x.avgR, 2)}</td><td>${x.tp} / ${x.stop} / ${x.manual}</td><td>${x.avgDurationH != null ? nf(x.avgDurationH, 1) + ' ч' : '—'}</td><td>${x.reliable ? 'можно сравнивать' : 'мало сделок'}</td></tr>`).join('');
  return `<div class="scroll"><table><tr><th>Класс</th><th>Горизонт</th><th>Настройки</th><th>Сделок</th><th>Прибыльных</th><th>Средний результат, R</th><th>Тейк / стоп / вручную</th><th>Длительность</th><th>Выборка</th></tr>${rows}</table></div>
  <p class="hint">R — результат в долях начального риска: +1 значит прибыль, равную риску до стопа. Группы из менее чем 10 сделок слишком малы для выводов, это не повод менять настройки. Отчёт описывает ваши прошлые сделки и не обещает будущего результата.</p>`;
}

function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
}

if (typeof document !== 'undefined') {
  let tries = 0;
  const mount = () => {
    const sec = document.getElementById('journal');
    if (!sec) { if (tries++ < 100) setTimeout(mount, 200); return; }
    if (document.getElementById('jRep')) return;
    const card = document.createElement('div'); card.id = 'jRep'; card.className = 'card glass';
    card.innerHTML = '<h2>Отчёт по настройкам</h2><p class="hint">При входе в сделку журнал запоминает класс актива, горизонт и все настройки анализа, а при закрытии итог: чем закончилась, сколько длилась, лучший и худший ход цены. По этим данным можно сравнить наборы настроек.</p><div class="row"><button class="btn sm" id="jRepShow">Показать отчёт</button><button class="btn sm ghost" id="jRepJson">Скачать JSON</button><button class="btn sm ghost" id="jRepCsv">Скачать CSV с настройками</button></div><div id="jRepOut"></div>';
    sec.appendChild(card);
    document.getElementById('jRepShow').onclick = () => { document.getElementById('jRepOut').innerHTML = reportHtml(journal.all()); };
    document.getElementById('jRepJson').onclick = () => download('investglass-journal.json', journal.exportJSON(), 'application/json');
    document.getElementById('jRepCsv').onclick = () => download('investglass-journal.csv', '\ufeff' + journal.toCSV(), 'text/csv;charset=utf-8');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
}
