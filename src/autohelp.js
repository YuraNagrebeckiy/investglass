// Пояснения к настройкам автоторговли: что значит «Мин. сила», «Только сильные», суммы, риск, места и плечо, и почему вход может быть отклонён.
// Только добавляет читаемые раскрывающиеся блоки под настройками панели (autopanel.js не меняется), стратегию и правила входа не трогает.
// Панель при каждой перерисовке пересобирает свой HTML, поэтому модуль следит за страницей и дополняет настройки заново; раскрытые блоки запоминаются (ig_aph_open).
import { strengthLevels, effectText } from './engine/strengthhelp.js';

const KEY = 'ig_aph_open';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const openSet = (() => { try { return new Set(JSON.parse(localStorage.getItem(KEY)) || []); } catch { return new Set(); } })();
const saveOpen = () => { try { localStorage.setItem(KEY, JSON.stringify([...openSet])); } catch { /* нет места */ } };

const CSS = `.aph{margin:12px 0}.aph h4{margin:0 0 6px;font-size:15px}
.aph details,.aph-w{border:1px solid var(--field-b);border-radius:10px;margin:6px 0;background:var(--kpi);color:var(--txt)}
.aph summary,.aph-w>summary{cursor:pointer;padding:10px 12px;font-size:14px;font-weight:600;color:var(--txt)}
.aph .b,.aph-w>.b{padding:2px 12px 12px;font-size:13.5px;line-height:1.55;color:var(--txt)}
.aph .b p{margin:6px 0}.aph .b table{border-collapse:collapse;margin:6px 0}.aph .b td,.aph .b th{border:1px solid var(--field-b);padding:4px 9px;text-align:left}
.aph-note{margin:6px 0;padding:9px 12px;border-left:4px solid var(--accent,var(--field-b));background:var(--kpi);color:var(--txt);border-radius:6px;font-size:13.5px;line-height:1.5}`;

const REASONS = [
  ['Сигнал пропал', 'при пересчёте нет LONG или SHORT, условий входа больше нет'],
  ['Данных недостаточно', 'свечей не хватает для расчёта или они не загрузились'],
  ['Long или Short выключен', 'направление отключено галочкой в настройках'],
  ['Только сильные', 'включён режим, а сигнал обычный'],
  ['Сила ниже порога', 'сила сигнала меньше значения «Мин. сила»'],
  ['Расчёт устарел', 'пересчёт старше 20 минут'],
  ['Цена ушла от сигнала', 'цена отошла от точки входа больше чем на 0,5 ATR'],
  ['Красный индикатор на уточнении входа', 'на младшем таймфрейме есть красный индикатор против сделки'],
  ['Нет свободных мест', 'уже открыто столько позиций, сколько указано в «Макс. позиций»'],
  ['Не хватает денег', 'свободных денег меньше минимальной суммы входа, или лот дороже допустимого'],
];

export function helpSections() {
  const lv = strengthLevels();
  const table = `<table><tr><th>Зелёных индикаторов на подтверждающем таймфрейме</th><th>Сила сигнала</th></tr>${lv.map((l) => `<tr><td>${l.greens} из 3</td><td><b>${l.strength}</b></td></tr>`).join('')}</table>`;
  return [
    ['str', 'Мин. сила сигнала: что это',
      `<p><b>Это не «согласие» из таблицы результатов.</b> Сила считается ядром анализа отдельно по каждой идее: на основном и подтверждающем таймфреймах каждый из трёх индикаторов (EMA, MACD, RSI) получает цвет, зелёный +1, жёлтый 0, красный −1. Оценки усредняются (основной таймфрейм весит больше), и результат переводится в шкалу 0–100: 0 это всё красное, 50 нейтрально, 100 всё зелёное.</p>
      <p>Чтобы идея вообще дошла до проверки силы, нужны три зелёных индикатора на основном таймфрейме и ни одного красного на подтверждающем. Поэтому у таких идей сила не бывает ниже ${lv[0].strength} и принимает только четыре значения:</p>${table}
      <p>Порог «Мин. сила» отсекает идеи с силой ниже указанной. Всё, что ниже ${lv[0].strength}, ничего не меняет: например, значение 55 или 60 работает так же, как 0. Чтобы фильтр действовал, ставьте от ${lv[0].strength + 1} до 100.</p>`],
    ['strong', 'Только сильные',
      `<p>Пропускает идеи со статусом «сильный сигнал»: все три индикатора зелёные и на основном, и на подтверждающем таймфрейме, и на младшем таймфрейме нет красного. Практически это то же, что «Мин. сила» 100. Остальные идеи (сила ${lv.slice(0, -1).map((l) => l.strength).join(', ')}) отклоняются с причиной «только сильные».</p>`],
    ['dir', 'Long и Short',
      '<p>Long ставит на рост цены, Short на падение. Если направление выключено, идеи в эту сторону отклоняются, причина записывается в журнал решений. Выключите Short, если не хотите сделок «на падение» (на Мосбирже они идут с маржой).</p>'],
    ['bud', 'Выделить',
      '<p>Сумма, которую автоторговля может потратить. При включении она замораживается в кабинете на счёте выбранного брокера и недоступна в других разделах, пока автоторговля не выключена. Больше свободных денег брокера в кабинете выделить нельзя. Менять можно и во время работы: увеличить за счёт свободных денег кабинета, уменьшить за счёт свободных для входов.</p>'],
    ['size', 'Сумма входа от и до',
      '<p>Сумма одной сделки: свободные деньги делятся на свободные места, результат ограничивается диапазоном «от — до», покупается целое число лотов. Если лот дороже доли, берётся один лот. «До» 0 означает без верхнего предела.</p>'],
    ['risk', 'Риск для R, %',
      '<p>На размер сделки не влияет (так подписано у поля). Нужен для оценки результата в R: прибыль сделки делится на сумму, которую вы потеряли бы по стопу, получается кратность риска.</p>'],
    ['mo', 'Макс. позиций',
      '<p>Сколько сделок может быть открыто одновременно по этому счёту. На это число делятся свободные деньги, поэтому чем больше мест, тем меньше каждая сделка. Когда места заняты, новые идеи пропускаются.</p>'],
    ['lev', 'Плечо (только крипта)',
      '<p>Работает как бессрочный контракт с изолированной маржой: залог равен объёму, делённому на плечо, комиссия берётся с объёма, каждые 8 часов начисляется фандинг, при ликвидации теряется весь залог. На Мосбирже плечо всегда ×1.</p>'],
    ['why', 'Почему вход мог быть отклонён',
      `<table><tr><th>Причина</th><th>Что значит</th></tr>${REASONS.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table><p>Причины видны в «Наблюдении за сигналами» в «Кабинете» и в журнале решений панели.</p>`],
  ];
}

const sec = (k, t, b) => `<details data-k="${k}"${openSet.has(k) ? ' open' : ''}><summary>${esc(t)}</summary><div class="b">${b}</div></details>`;
export const helpHtml = () => `<h4>Пояснения к настройкам</h4>${helpSections().map(([k, t, b]) => sec(k, t, b)).join('')}`;

function bind(d) { d.addEventListener('toggle', () => { const k = d.dataset.k; if (!k) return; if (d.open) openSet.add(k); else openSet.delete(k); saveOpen(); }); }

function enhance() {
  const det = document.getElementById('apDet');
  if (!det || det.__aph) return;
  const str = document.getElementById('apStr'), strong = document.getElementById('apStrong');
  if (!str || !strong) return;
  det.__aph = true;
  if (!document.getElementById('aphStyle')) { const s = document.createElement('style'); s.id = 'aphStyle'; s.textContent = CSS; document.head.appendChild(s); }
  const lab = str.closest('label');
  if (lab && lab.firstChild && lab.firstChild.nodeType === 3) lab.firstChild.nodeValue = 'Мин. сила сигнала, 0–100';
  const row = str.closest('div');
  const note = document.createElement('div');
  note.id = 'apStrNote'; note.className = 'aph-note';
  const upd = () => { note.innerHTML = '<b>Что это значит сейчас:</b> ' + esc(effectText(parseFloat(String(str.value).replace(',', '.')))) + (strong.checked ? ' Включено «Только сильные»: нужна сила 100.' : ''); };
  str.addEventListener('input', upd); strong.addEventListener('change', upd); upd();
  if (row) row.insertAdjacentElement('afterend', note); else det.appendChild(note);
  const help = document.createElement('div');
  help.className = 'aph'; help.innerHTML = helpHtml();
  help.querySelectorAll('details').forEach(bind);
  note.insertAdjacentElement('afterend', help);
  const hint = det.querySelector(':scope > p.hint');
  if (hint) {
    const w = document.createElement('details');
    w.className = 'aph-w'; w.dataset.k = 'long';
    if (openSet.has('long')) w.open = true;
    w.innerHTML = '<summary>Как работают деньги, заморозка и перезагрузка</summary><div class="b"></div>';
    hint.replaceWith(w);
    w.querySelector('.b').appendChild(hint);
    bind(w);
  }
}

if (typeof document !== 'undefined' && typeof localStorage !== 'undefined') {
  enhance();
  new MutationObserver(enhance).observe(document.body, { childList: true, subtree: true });
}
