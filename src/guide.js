import { soundOn, play } from './ui.js';
import { setHelp, helpOn } from './glossary.js';
import { setTheme, themeMode } from './theme.js';

const $ = (id) => document.getElementById(id);
const head = document.querySelector('header');
const cfg = document.createElement('button');
cfg.id = 'cfg'; cfg.className = 'mini'; cfg.title = 'Настройки'; cfg.textContent = '⚙';
if (head) head.insertBefore(cfg, $('theme'));

const TOUR_VER = 'v2';

// page: data-tab вкладки или «=Название» для вкладок, которые добавляют другие модули. sel: что подсветить (через запятую запасные варианты).
// Окно «Общий анализ» и окно актива не открываются тут сами: они запускают большой просмотр, поэтому объяснены текстом.
const STEPS = [
  { sec: 'Начало', t: 'Добро пожаловать в InvestGlass', x: 'Приложение помогает отобрать облигации, посмотреть сигналы по акциям, фондам, металлам, валютам и крипте, вести игровой счёт и журнал сделок. Это не инвестиционная рекомендация: решения принимаете вы. Тур проходит по всем разделам и кнопкам. Ничего скачивать не нужно, только пояснения. Кнопка «Следующий раздел» перескакивает вперёд, «Пропустить» закрывает тур.' },
  { sec: 'Начало', sel: '#tabs', t: 'Разделы сверху', x: 'Облигации, Анализ, Общий анализ, Кабинет, Журнал, Данные и другие вкладки. Нажатие переключает страницу. Мы пройдём их по порядку, а тур сам будет открывать нужную вкладку.' },
  { sec: 'Начало', sel: '#usr', t: 'Профиль и облако', x: 'Здесь вход в аккаунт, смена пароля и выход. Журнал, кабинет и планы хранятся отдельно для каждого аккаунта и сохраняются в Google Таблицу: на втором устройстве войдите с теми же именем и паролем, и данные подтянутся сами. Новое с другого устройства приходит примерно раз в 25 секунд, кабинет и журнал отправляются сразу.' },
  { sec: 'Начало', sel: '#snd', t: 'Звук', x: 'Колокольчик включает звуковые сигналы: загрузка закончена, цена дошла до уровня, хорошая сделка, разворот. Серый значок значит, что звук выключен.' },
  { sec: 'Начало', sel: '#theme', t: 'Тема', x: 'Переключает светлую и тёмную тему. Вариант «Авто» можно выбрать в настройках.' },
  { sec: 'Начало', sel: '#cfg', t: 'Настройки', x: 'Пояснения сложных слов, звук и проверка звуков, тема, профиль, повторный запуск этого тура и подсказка по установке на экран телефона. Подчёркнутые слова в приложении можно нажать, чтобы увидеть объяснение простым языком.' },

  { sec: 'Облигации', page: 'bonds', sel: '#bLoad', t: 'Подгрузить информацию', x: 'Скачивает всю базу облигаций Мосбиржи и свежие цены. Видны процент, этап и оставшееся время, в конце прозвучит сигнал, если звук включён. Начинайте всегда с этой кнопки.' },
  { sec: 'Облигации', page: 'bonds', sel: '#bLive', t: 'Свежие цены с биржи', x: 'Галочка просит обновить цены и обороты напрямую с MOEX. Если биржа недоступна, приложение возьмёт последнюю сохранённую копию и скажет об этом в строке под кнопкой.' },
  { sec: 'Облигации', page: 'bonds', sel: '#f_traded, #bonds .card', t: 'Что показывать', x: 'После загрузки появится блок отбора. Верхние галочки: только бумаги с торгами, только рубли, категории (ОФЗ, корпоративные 1, 2 и 3 эшелона, ВДО) и отметка «Я квалифицированный инвестор», которая открывает бумаги только для квалов.' },
  { sec: 'Облигации', page: 'bonds', sel: '#f_coupon, #bonds .card', t: 'Доходность и купон', x: 'Тип купона (ежемесячный, любой с купоном, любой) и границы доходности к погашению. Чем выше доходность, тем выше риск: слишком высокая обычно значит проблемы у эмитента.' },
  { sec: 'Облигации', page: 'bonds', sel: '#f_minV, #bonds .card', t: 'Ликвидность', x: 'Минимальный оборот и число сделок за день и максимальный спред покупки и продажи. Они защищают от бумаг, которые трудно продать без потерь.' },
  { sec: 'Облигации', page: 'bonds', sel: '#f_minM, #bonds .card', t: 'Срок и риск', x: 'Срок до погашения от и до, максимальный уровень риска от 1 до 5, переключатели «Без оферты» и «Без амортизации», сортировка по доходности, ликвидности или риску.' },
  { sec: 'Облигации', page: 'bonds', sel: '#fSteps, #bonds .card', t: 'Воронка отбора', x: 'Показывает, сколько бумаг осталось после каждого условия. Меняйте условия, пока не останется 5–10 вариантов.' },
  { sec: 'Облигации', page: 'bonds', sel: '#fTop, #bonds .card', t: 'Отобрать топ-10 и сбросить', x: '«Отобрать топ-10» кладёт лучшие бумаги в отобранные одной кнопкой. «Сбросить условия» возвращает стандартные настройки отбора. Любую бумагу можно открыть из списка и отобрать по одной.' },
  { sec: 'Облигации', page: 'bonds', sel: '#short', t: 'Отобранные бумаги', x: 'Здесь лежат выбранные облигации и их доли. Кнопка «Доли поровну» делит сумму между ними одинаково.' },
  { sec: 'Облигации', page: 'bonds', sel: '#pCalc', t: 'Портфель и сложный процент', x: 'Укажите первый взнос, пополнение в месяц, срок, налог на купоны (с каждого или в конце), НДФЛ, ставку на свободные деньги и брокера. Кнопка «Рассчитать портфель» покажет рост и сравнение.' },
  { sec: 'Облигации', page: 'bonds', sel: '#bPick', t: 'Одна бумага', x: 'Выберите бумагу из отобранных, и поля заполнятся сами: цена, купон, срок. Ниже брокер и комиссии, план (стартовая сумма, пополнение, горизонт) и вклад для сравнения: по средним ставкам ЦБ, по ключевой ставке со спредом или вручную.' },
  { sec: 'Облигации', page: 'bonds', sel: '#calc', t: 'Рассчитать и результат', x: 'Кнопка «Рассчитать» строит график: облигация, вклад и внесённые деньги. Над графиком показатели и предупреждения, ниже таблица «По месяцам» с купонами, налогом и пополнениями.' },

  { sec: 'Анализ', page: 'scan', sel: '#mkt', t: 'Что анализировать', x: 'Крипта OKX (топ-100), Акции MOEX, Фонды MOEX и Металлы. Переключатель выбирает рынок, который просматривает кнопка ниже.' },
  { sec: 'Анализ', page: 'scan', sel: '#lvBox, #mkt', t: 'Эшелоны акций', x: 'Для акций можно ограничить список 1, 2 и 3 эшелонами листинга. Чем выше номер, тем рискованнее и менее ликвидны бумаги.' },
  { sec: 'Анализ', page: 'scan', sel: '#mode', t: 'Подход', x: '«По тренду» ищет бумаги, где индикаторы идут в одну сторону. «От перекупленности и перепроданности» ищет возможный разворот. Подход меняет логику сигналов.' },
  { sec: 'Анализ', page: 'scan', sel: '#scanBtn', t: 'Проанализировать всё', x: 'Запускает просмотр выбранного рынка. В таблице светофор по каждому активу: MACD, EMA и RSI на нескольких таймфреймах. Зелёный значит сигнал в пользу направления, красный против.' },
  { sec: 'Анализ', page: 'scan', sel: '#sndBtn', t: 'Звук анализа', x: 'Включает сигнал, когда появляется хороший вход или разворот. Работает, пока страница открыта.' },
  { sec: 'Анализ', page: 'scan', sel: '#view', t: 'Long, Short, Избранное, Все', x: 'Фильтр таблицы: сделки на рост, сделки на падение, ваши избранные активы со звёздочкой или всё сразу.' },
  { sec: 'Анализ', page: 'scan', sel: '#scanTbl, #scan .card', t: 'Окно актива', x: 'Нажмите на строку, и откроется окно актива: график со свечами и индикаторами, план сделки со стопом и целью, риск, новости и свечные фигуры. Линию «План: стоп» на графике можно потянуть; ниже поля «Мой стоп» и «Мой тейк» связаны с графиком, а объём пересчитывается при том же риске. Кнопка «Купить» открывает покупку на игровой счёт. «Параметры сделки» записывают вход в журнал: рекомендация приложения хранится отдельно от ваших уровней.' },

  { sec: 'Общий анализ', sel: '#ogBtn', t: 'Общий анализ', x: 'Одна кнопка просматривает акции, фонды, металлы, валюты и крипту сразу на трёх горизонтах: краткосрок, среднесрок и долгосрок. Показаны только активы, где индикаторы согласны, структура рынка (BOS и CHoCH) подтверждает направление, нет противоположной фигуры, а прибыль к риску после комиссий достаточна. Кнопку мы не нажимаем: просмотр долгий. Нажмите её сами, когда закончите тур.' },
  { sec: 'Общий анализ', sel: '#ogBtn', t: 'Что внутри окна', x: 'Вкладки горизонтов с числом находок, фильтры по рынку и по направлению, галочки «Анализировать» для классов активов, раздел «Настройки анализа» с индикаторами, параметрами, стопом и тейком для каждого класса. Строка в таблице открывает карточку с блоком «Почему актив прошёл проверки» и пояснением каждого числа, а внизу справка «Как читать индикаторы».' },
  { sec: 'Общий анализ', sel: '#ogBtn', t: 'Слежение каждые 30 минут', x: 'Галочки «Следить каждые 30 минут» пересматривают выбранный горизонт сами, пока страница открыта. При новом совпадении звучит сигнал, а на кнопке «Общий анализ» появляется число актуальных сделок. «Просканировать заново» запускает полный просмотр вручную.' },

  { sec: 'Кабинет', page: '=Кабинет', sel: '#cabinet h2, #cabinet', t: 'Кабинет', x: 'Игровой счёт со стартом 100 000 ₽. Деньги виртуальные, реальные заявки не отправляются, но налоги, комиссии и остатки считаются как в жизни. Вверху общий капитал: стоимость портфеля, свободные средства, прибыль, доходность, комиссии и налоги.' },
  { sec: 'Кабинет', page: '=Кабинет', sel: '#cabTopGo, #cabinet', t: 'Кошелёк', x: 'Деньги вне брокера. «Добавить деньги» пополняет кошелёк. Чтобы покупать, сначала заведите деньги на счёт брокера.' },
  { sec: 'Кабинет', page: '=Кабинет', sel: '#cabBrkGo, #cabCryGo, #cabinet', t: 'Брокеры', x: 'Добавьте брокера, у которого у вас реальный счёт: комиссии и тарифы возьмутся из его настроек. Отдельный брокер по крипте держит рубли и доллары (USDT равен USD). У каждого брокера кнопки «Завести» и «Вывести», налог с прибыли удерживается при выводе, а сумма налога видна заранее.' },
  { sec: 'Кабинет', page: '=Кабинет', sel: '#cabReset, #cabinet', t: 'История и сброс', x: 'Внизу история всех операций с остатками до и после. «Начать с нуля» возвращает 100 000 ₽ и стирает журнал сделок безвозвратно, нажимайте осознанно. Валютный налог за год можно оплатить кнопкой из кошелька.' },

  { sec: 'Валюты', page: '=Валюты', sel: '#fx, #fxTop', t: 'Валюты', x: 'Доллар, евро, юань и мировые пары. Приложение пишет, когда валюта «переоценена» или «недооценена», по нажатию на пару показывает признаки, причины движения и новости. Покупка и продажа валюты на игровой счёт идёт отсюда, налог по валюте считается в кабинете.' },

  { sec: 'Журнал', page: 'journal', sel: '#jTbl', t: 'Журнал сделок', x: 'Записи входов с ценой, стопом, тейком и состоянием индикаторов на момент входа. Нажмите запись: откроются график, расчёт прибыли и советы по выходу. Журнал синхронизируется между вашими устройствами.' },
  { sec: 'Журнал', page: 'journal', sel: '#jTbl', t: 'Стоп и тейк после входа', x: 'У открытой сделки стоп и тейк можно двигать формой с причиной. Начальные уровни остаются, история движений сохраняется, чтобы потом разобрать, помогло ли решение.' },
  { sec: 'Журнал', page: 'journal', sel: '#jTbl', t: 'Закрытие и снимок показателей', x: 'При закрытии сделки приложение запоминает результат и в фоне фиксирует состояние MACD, EMA и RSI на выходе. Эти снимки показывают, какие сигналы предупреждали о развороте.' },
  { sec: 'Журнал', page: 'journal', sel: '#jTbl', t: 'Рекомендация и ваш вход', x: 'Карточка сравнивает, что советовало приложение и что сделали вы: ваши стоп и тейк против рекомендованных. Группы меньше 10 сделок отмечены как малая выборка, к ним нельзя относиться как к статистике.' },
  { sec: 'Журнал', page: 'journal', sel: '#jCsv', t: 'Скачать CSV', x: 'Выгружает журнал в таблицу для Excel и Google Таблиц. Это единственная кнопка тура, которая скачивает файл, и нажимать её не нужно.' },

  { sec: 'Данные', page: 'info', sel: '#infoBox, #info .card', t: 'Источники и актуальность', x: 'Откуда взяты данные, когда обновлялись и какие источники недоступны. Если биржа недоступна, приложение использует сохранённую копию и пишет об этом. Смотрите сюда, если цены кажутся устаревшими.' },

  { sec: 'Конец', page: 'bonds', sel: '#cfg', t: 'Готово', x: 'Тур можно пройти заново в настройках. Начните с вкладки «Облигации»: нажмите «Подгрузить информацию». Приложение показывает расчёты и статистические сигналы, а не индивидуальные рекомендации.' },
];

let ti = -1, hole, card, dim, onMove, token = 0;
const tabBtn = (label) => [...document.querySelectorAll('#tabs button')].find((b) => b.textContent.trim() === label);
const exists = (s) => {
  if (!s) return null;
  for (const one of s.split(',')) {
    let e = document.querySelector(one.trim());
    if (!e || !(e.offsetParent !== null || getComputedStyle(e).position === 'fixed')) continue;
    if (e.tagName === 'INPUT' && e.closest('label')) e = e.closest('label');
    return e;
  }
  return null;
};
function goPage(p) {
  if (!p) return false;
  const b = p.startsWith('=') ? tabBtn(p.slice(1)) : document.querySelector(`#tabs button[data-tab='${p}']`);
  if (b && !b.classList.contains('on')) { b.click(); return true; }
  return false;
}

function endTour(done = true) {
  [hole, card, dim].forEach((e) => e && e.remove());
  hole = card = dim = null;
  window.removeEventListener('resize', onMove); window.removeEventListener('scroll', onMove, true);
  document.removeEventListener('keydown', onKey);
  if (done) localStorage.setItem('ig_tour', TOUR_VER);
  ti = -1;
}
function onKey(e) { if (e.key === 'Escape') endTour(); }

function place(target) {
  if (!hole) return;
  if (target) {
    const r = target.getBoundingClientRect(), p = 8;
    Object.assign(hole.style, { left: r.left - p + 'px', top: r.top - p + 'px', width: r.width + 2 * p + 'px', height: r.height + 2 * p + 'px' });
  } else Object.assign(hole.style, { left: '50%', top: '40%', width: '0px', height: '0px' });
}

function nextSection(i) {
  const cur = STEPS[i].sec;
  for (let k = i + 1; k < STEPS.length; k++) if (STEPS[k].sec !== cur) return k;
  return -1;
}

function show(i) {
  const s = STEPS[i];
  ti = i;
  const last = i === STEPS.length - 1, ns = nextSection(i);
  card.innerHTML = `<small class='hint'></small><h3></h3><p></p><div class='tour-n'><span><button class='mini' data-a='skip'>Пропустить</button>${ns > 0 && !last ? ` <button class='mini' data-a='sec'>Следующий раздел</button>` : ''}</span><span><button class='mini' data-a='prev' ${i === 0 ? 'disabled' : ''}>Назад</button> <button class='btn sm' data-a='next'>${last ? 'Готово' : 'Далее'}</button></span></div>`;
  card.querySelector('small').textContent = `${s.sec}, шаг ${i + 1} из ${STEPS.length}`;
  card.querySelector('h3').textContent = s.t;
  card.querySelector('p').textContent = s.x;
  const moved = goPage(s.page);
  const run = ++token;
  setTimeout(() => {
    if (run !== token || !hole) return;
    const target = exists(s.sel);
    if (target) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => {
      if (run !== token || !hole) return;
      onMove = () => place(target);
      place(target);
      window.addEventListener('resize', onMove); window.addEventListener('scroll', onMove, true);
    }, target ? 380 : 0);
  }, moved ? 400 : 40);
}

export function startTour() {
  if (ti >= 0) return;
  dim = document.createElement('div'); dim.className = 'tour-dim';
  hole = document.createElement('div'); hole.className = 'tour-hole';
  card = document.createElement('div'); card.className = 'tour-card'; card.setAttribute('role', 'dialog');
  document.body.append(dim, hole, card);
  card.addEventListener('click', (e) => {
    const a = e.target.dataset.a;
    if (a === 'skip') endTour();
    if (a === 'prev' && ti > 0) show(ti - 1);
    if (a === 'sec') { const n = nextSection(ti); if (n > 0) show(n); }
    if (a === 'next') {
      if (ti >= STEPS.length - 1) { endTour(); goPage('bonds'); window.scrollTo({ top: 0, behavior: 'smooth' }); } else show(ti + 1);
    }
  });
  document.addEventListener('keydown', onKey);
  show(0);
}

function openSettings() {
  let sh = $('cfgSheet');
  if (!sh) { sh = document.createElement('div'); sh.id = 'cfgSheet'; sh.className = 'sheet'; document.body.appendChild(sh); }
  const th = themeMode();
  sh.innerHTML = `<div class='panel' style='max-width:560px'><div class='sh-head'><h2>Настройки</h2><button class='mini' id='cfgX'>Закрыть</button></div>
  <div class='set'><div><b>Пояснения сложных слов</b><p>Подчёркнутые слова можно навести или нажать, чтобы увидеть объяснение простым языком.</p></div><label class='sw'><input type='checkbox' id='cfgHelp' ${helpOn() ? 'checked' : ''}><span></span></label></div>
  <div class='set'><div><b>Звук уведомлений</b><p>Сигналы о загрузке, цене, хорошей сделке и развороте.</p></div><label class='sw'><input type='checkbox' id='cfgSnd' ${soundOn() ? 'checked' : ''}><span></span></label></div>
  <div class='row'><button class='mini' data-s='price'>Звук цены</button><button class='mini' data-s='deal'>Звук хорошей сделки</button><button class='mini' data-s='reversal'>Звук разворота</button></div>
  <div class='set'><div><b>Тема</b><p>Светлая, тёмная или как в настройках телефона.</p></div><div class='seg' id='cfgTheme'><button data-v='light' class='${th === 'light' ? 'on' : ''}'>Светлая</button><button data-v='dark' class='${th === 'dark' ? 'on' : ''}'>Тёмная</button><button data-v='auto' class='${th === 'auto' ? 'on' : ''}'>Авто</button></div></div>
  <div class='set'><div><b>Обучение</b><p>Пошаговый тур по всем разделам и кнопкам, включая новые функции. Скачивать ничего не нужно.</p></div><button class='btn sm' id='cfgTour'>Пройти заново</button></div>
  <div class='set'><div><b>Профиль</b><p>Журнал, рисунки и планы хранятся отдельно для каждого профиля и синхронизируются между устройствами.</p></div><button class='btn sm ghost' id='cfgUsr'>Открыть</button></div>
  <h3>Установка как приложение</h3>
  <p class='hint'><b>iPhone, Safari:</b> кнопка «Поделиться», затем «На экран Домой». <b>Android, Chrome:</b> меню с тремя точками, затем «Установить приложение». <b>Компьютер, Chrome или Edge:</b> значок установки справа в адресной строке.</p>
  <div class='note'>Приложение показывает расчёты и статистические сигналы. Это не индивидуальная инвестиционная рекомендация, все решения и риски остаются на вас.</div></div>`;
  sh.hidden = false;
  sh.querySelector('#cfgX').onclick = () => { sh.hidden = true; };
  sh.querySelector('#cfgHelp').onchange = (e) => setHelp(e.target.checked);
  sh.querySelector('#cfgSnd').onchange = (e) => { localStorage.setItem('ig_sound', e.target.checked ? '1' : '0'); const b = $('snd'); if (b) b.textContent = e.target.checked ? '🔔' : '🔕'; if (e.target.checked) play('price'); };
  sh.querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { const was = soundOn(); if (!was) localStorage.setItem('ig_sound', '1'); play(b.dataset.s); if (!was) setTimeout(() => localStorage.setItem('ig_sound', '0'), 1200); }; });
  sh.querySelector('#cfgTheme').onclick = (e) => { const v = e.target.dataset.v; if (!v) return; setTheme(v); sh.querySelectorAll('#cfgTheme button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); };
  sh.querySelector('#cfgTour').onclick = () => { sh.hidden = true; localStorage.removeItem('ig_tour'); startTour(); };
  sh.querySelector('#cfgUsr').onclick = () => { sh.hidden = true; const u = $('usr'); u && u.click(); };
}
cfg.onclick = openSettings;

window.IGGuide = { startTour, openSettings };
if (localStorage.getItem('ig_tour') !== TOUR_VER) setTimeout(startTour, 1200);
