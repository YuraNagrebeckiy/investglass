// Кнопка «Скачать список облигаций для наблюдения» в карточке брокера (кабинет). Файл cabinet.json читает наблюдение за облигациями на ПК (узнать о дефолте заранее).
// Подключается через реестр модулей кабинета (cabplug.js), как bonds2.js. В файл попадают только выпуски и количество.
// Здесь же подключаются новости по облигациям (bondnews.js): отдельным импортом, чтобы сбой одного модуля не ломал другой.
import { register } from './cabplug.js';
import { bondExport, bondCount, exportText, EXPORT_NAME } from './engine/bondexport.js';

function save(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

register({
  id: 'bondexport',
  brokerHtml: (b, c) => {
    if (!Object.keys(b.bonds || {}).length) return '';
    const n = bondCount(bondExport(c.getState()));
    return `<div class="row" style="margin-top:8px"><button class="mini bondExp" type="button">Скачать список облигаций для наблюдения (${n})</button></div><p class="hint bondExpMsg">Файл ${EXPORT_NAME} нужен программе на ПК, которая следит за новостями и ценами ваших облигаций и предупреждает о риске дефолта. В файл попадают только выпуски и количество, без денег и журнала.</p>`;
  },
  bind: (sec, c) => {
    sec.querySelectorAll('.bondExp').forEach((btn) => {
      btn.onclick = () => {
        const exp = bondExport(c.getState());
        if (!exp.brokers.length) { const m = sec.querySelector('.bondExpMsg'); if (m) m.textContent = 'Облигаций на счетах нет, выгружать нечего.'; return; }
        save(exportText(c.getState()), EXPORT_NAME);
        const m = sec.querySelector('.bondExpMsg'); if (m) m.textContent = `Скачано: ${EXPORT_NAME}, выпусков ${bondCount(exp)}. Положите файл в папку загрузок или в data программы на ПК и запустите наблюдение за облигациями.`;
      };
    });
  },
});

import('./bondnews.js').catch((e) => console.warn('bondnews.js', e));
if (typeof document !== 'undefined') setTimeout(() => { try { window.dispatchEvent(new Event('ig-ledger')); } catch { /* карточка обновится при следующем открытии */ } }, 500);
