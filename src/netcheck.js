import { net, reset, mark } from './data/net.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HOST = { okx: 'openapi.okx.com', okx2: 'www.okx.com', moex: 'iss.moex.com', bnb: 'data-api.binance.vision' };

export const TARGETS = [
  { id: 'okx', name: 'OKX (openapi.okx.com)', url: 'https://openapi.okx.com/api/v5/public/time' },
  { id: 'okx2', name: 'OKX (www.okx.com)', url: 'https://www.okx.com/api/v5/public/time' },
  { id: 'bnb', name: 'Binance (чтение из приложения)', url: 'https://data-api.binance.vision/api/v3/ping', cors: true },
  { id: 'moex', name: 'Мосбиржа (iss.moex.com)', url: 'https://iss.moex.com/iss/engines.json?iss.meta=off' },
  { id: 'cbr', name: 'Курсы ЦБ', url: 'https://www.cbr-xml-daily.ru/daily_json.js' },
  { id: 'cdn', name: 'Библиотека графиков (jsDelivr)', url: 'https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js', method: 'HEAD' },
  { id: 'gh', name: 'Страницы приложения (из кэша)', url: 'sw.js' },
  { id: 'sheet', name: 'Google Таблица', url: null },
];
export const results = {};
let when = 0, running = null, sheetUrl = undefined;

export const status = () => ({ results, when });
export function reachable(kind) {
  if (!when) return null;
  if (kind === 'crypto') return !!((results.okx && results.okx.ok) || (results.okx2 && results.okx2.ok));
  if (kind === 'moex') return !!(results.moex && results.moex.ok);
  if (kind === 'sheet') return !!(results.sheet && results.sheet.ok);
  return null;
}

async function one(t) {
  const c = new AbortController(), t0 = performance.now(), to = setTimeout(() => c.abort(), 6000);
  try {
    await fetch(t.url, { mode: t.cors ? 'cors' : 'no-cors', cache: 'no-store', method: t.method || 'GET', signal: c.signal });
    return { ok: true, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    return { ok: false, ms: Math.round(performance.now() - t0), kind: e.name === 'AbortError' ? 'timeout' : 'fail' };
  } finally { clearTimeout(to); }
}

async function sheetTarget() {
  if (sheetUrl === undefined) sheetUrl = await fetch('config/sheets.json', { cache: 'no-store' }).then((r) => r.json()).then((c) => (c && c.url) || null).catch(() => null);
  return sheetUrl;
}

// Чистая функция: из результатов проверки делает список сообщений (ничего не показывает, если всё в порядке).
// Строка «Страницы приложения» не учитывается: её может отдать служебный кэш приложения, даже когда сети нет.
export function verdict(r) {
  const msgs = [], ok = (id) => !!(r[id] && r[id].ok), has = (id) => !!r[id];
  const netOk = ['cbr', 'cdn', 'sheet'].some(ok);
  if (!netOk) return [{ id: 'offline', title: 'Нет связи или она очень слабая.', text: 'Приложение покажет последние сохранённые данные и подключится, когда сеть появится. Если включён VPN, попробуйте выключить его или сменить сервер: на некоторых сетях он не пропускает трафик.' }];
  if (has('moex') && !ok('moex')) {
    msgs.push(r.moex.kind === 'fail'
      ? { id: 'moex-cert', title: 'Мосбиржа не открывается с этой сети.', text: 'Чаще всего так бывает, когда на устройстве не установлены сертификаты Минцифры, которые теперь использует биржа, или адрес закрыт провайдером. Акции и фонды пока берутся из сохранённой копии.' }
      : { id: 'moex-slow', title: 'Мосбиржа не отвечает.', text: 'Возможна перегрузка канала или блокировка. Акции и фонды пока берутся из сохранённой копии.' });
  }
  if (has('okx') && has('okx2') && !ok('okx') && !ok('okx2')) {
    msgs.push(ok('bnb')
      ? { id: 'crypto-bnb', title: 'OKX с этой сети недоступен.', text: 'Крипта берётся с Binance: цены близки к OKX, но не совпадают.' }
      : { id: 'crypto', title: 'OKX и Binance напрямую недоступны с этой сети.', text: 'Крипта показывается из сохранённой копии. Её обновляет задание GitHub (раз в 3 часа) и устройства, где всё открывается.' });
  }
  if (has('sheet') && !ok('sheet')) msgs.push({ id: 'sheet', title: 'Google Таблица не открывается с этой сети.', text: 'Вход в облако и копии из таблицы недоступны. Копии рынков берутся из репозитория.' });
  return msgs;
}

export function report(r = results) {
  const lines = TARGETS.filter((t) => r[t.id]).map((t) => `${r[t.id].ok ? 'OK ' : 'НЕТ'} ${t.name}: ${r[t.id].ok ? r[t.id].ms + ' мс' : r[t.id].kind === 'timeout' ? 'нет ответа за 6 с' : 'быстрый отказ (' + r[t.id].ms + ' мс)'}`);
  return `Проверка сети ${new Date().toLocaleString('ru-RU')}\n` + lines.join('\n');
}

export function probe() {
  if (running) return running;
  running = (async () => {
    const su = await sheetTarget();
    const list = TARGETS.filter((t) => t.id !== 'sheet' || su).map((t) => (t.id === 'sheet' ? { ...t, url: su } : t.id === 'gh' ? { ...t, url: new URL(t.url, location.href).href } : t));
    const res = await Promise.all(list.map(async (t) => [t.id, await one(t)]));
    Object.keys(results).forEach((k) => delete results[k]);
    res.forEach(([id, r]) => { results[id] = r; if (HOST[id]) (r.ok ? reset : (h) => mark(h, false))(HOST[id]); });
    when = Date.now();
    render();
    return results;
  })().finally(() => { running = null; });
  return running;
}

// ---------- Мастер установки сертификатов Минцифры ----------
// Файлы лежат на официальном статическом сервере Госуслуг (gu-st.ru), приложение их не хранит и не изменяет.
export const CERT = {
  root: { name: 'Корневой сертификат', url: 'https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt' },
  sub: { name: 'Выпускающий сертификат', url: 'https://gu-st.ru/content/lending/russian_trusted_sub_ca_pem.crt' },
  page: 'https://www.gosuslugi.ru/crt',
  moex: 'https://www.moex.com/kak-sohranit-dostup-k-servisam-birzhi',
};

export function platform(ua = navigator.userAgent, pf = navigator.platform, touch = navigator.maxTouchPoints) {
  if (/iPhone|iPad|iPod/.test(ua) || (/Mac/.test(pf) && touch > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  if (/Mac/.test(ua) || /Mac/.test(pf)) return 'mac';
  return 'other';
}

const PNAME = { ios: 'iPhone или iPad', android: 'Android', windows: 'Windows', mac: 'macOS', other: 'ваша система' };
export function wizardSteps(p) {
  const dl = (k, t, x) => ({ t, x, dl: k });
  if (p === 'ios') return [
    dl('root', 'Скачайте корневой сертификат', 'Нажмите кнопку. Safari спросит, разрешить ли загрузку профиля: нажмите «Разрешить».'),
    { t: 'Установите его в настройках', x: 'Откройте «Настройки»: вверху появится строка «Профиль загружен». Нажмите её, затем «Установить», введите код-пароль, снова «Установить» и «Готово». Делайте это сразу: если подождать, профиль удалится сам.' },
    dl('sub', 'Скачайте выпускающий сертификат', 'Так же нажмите «Разрешить» и сразу установите его в «Настройках» (строка «Профиль загружен»).'),
    { t: 'Включите доверие', x: '«Настройки» → «Основные» → «Об этом устройстве» → в самом низу «Доверие сертификатам». Включите переключатель у Russian Trusted Root CA и нажмите «Дальше». Без этого шага ничего не заработает.' },
  ];
  if (p === 'android') return [
    dl('root', 'Скачайте корневой сертификат', 'Нажмите кнопку, файл сохранится в «Загрузки».'),
    { t: 'Установите его', x: '«Настройки» → «Безопасность» (или «Защита и конфиденциальность») → «Шифрование и учётные данные» → «Установка сертификатов» → «Сертификат ЦА» → выберите файл из «Загрузки» и подтвердите. Названия пунктов зависят от модели.' },
    dl('sub', 'Скачайте выпускающий сертификат', 'Так же сохраните файл.'),
    { t: 'Установите и его', x: 'Повторите тот же путь в настройках и выберите второй файл.' },
  ];
  if (p === 'windows') return [
    dl('root', 'Скачайте корневой сертификат', 'Нажмите кнопку, файл сохранится в «Загрузки».'),
    { t: 'Установите его', x: 'Откройте файл двойным щелчком → «Установить сертификат» → «Текущий пользователь» → «Поместить все сертификаты в следующее хранилище» → «Обзор» → «Доверенные корневые центры сертификации» → «Далее» → «Готово».' },
    dl('sub', 'Скачайте выпускающий сертификат', 'Так же сохраните файл.'),
    { t: 'Установите и его', x: 'Те же шаги, но в «Обзор» выберите «Промежуточные центры сертификации». Затем полностью закройте браузер и откройте снова. Firefox хранит сертификаты отдельно: «Настройки» → «Приватность и защита» → «Сертификаты» → «Просмотр сертификатов» → «Центры сертификации» → «Импортировать».' },
  ];
  if (p === 'mac') return [
    dl('root', 'Скачайте корневой сертификат', 'Нажмите кнопку, файл сохранится в «Загрузки».'),
    { t: 'Установите его', x: 'Двойной щелчок по файлу откроет «Связку ключей»: добавьте сертификат, найдите его в списке, откройте двойным щелчком, раскройте «Доверие» и выберите «Всегда доверять». Подтвердите паролем.' },
    dl('sub', 'Скачайте выпускающий сертификат', 'Так же сохраните файл.'),
    { t: 'Установите и его', x: 'Повторите те же шаги для второго файла и перезапустите браузер.' },
  ];
  return [{ t: 'Откройте официальную инструкцию', x: 'Для вашей системы шаги подробно описаны на странице Госуслуг и на странице биржи (ссылки ниже).' }];
}

function wizardHtml(p, res) {
  const steps = wizardSteps(p);
  const isIos = p === 'ios';
  return `<div class="panel" style="max-width:640px"><div class="sh-head"><h2>Сертификаты для Мосбиржи</h2><button class="mini" id="cwX">Закрыть</button></div>
  <p class="hint">Система: ${esc(PNAME[p])}. Нужно один раз скачать два файла с официального сервера Госуслуг и включить им доверие. Автоматически сайт это сделать не может, поэтому шагов несколько. Установка корневого сертификата означает, что вы доверяете этому центру, решение за вами.</p>
  ${isIos ? '<p class="note">Если приложение открыто с экрана «Домой», скачивание лучше начать в Safari: откройте адрес приложения в Safari и нажмите кнопки там.</p>' : ''}
  ${steps.map((s, i) => `<div class="card glass" style="padding:14px;margin:10px 0"><h3 style="margin:0 0 6px;text-transform:none;letter-spacing:0;font-size:16px;color:var(--txt)">Шаг ${i + 1}. ${esc(s.t)}</h3><p>${esc(s.x)}</p>${s.dl ? `<a class="btn" href="${CERT[s.dl].url}" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none">Скачать: ${esc(CERT[s.dl].name.toLowerCase())}</a>` : ''}</div>`).join('')}
  <div class="card glass" style="padding:14px;margin:10px 0"><h3 style="margin:0 0 6px;text-transform:none;letter-spacing:0;font-size:16px;color:var(--txt)">Шаг ${steps.length + 1}. Проверьте</h3><p>Закройте приложение полностью и откройте снова, затем нажмите кнопку.</p><button class="btn" id="cwCheck">Проверить, что Мосбиржа открывается</button><p id="cwRes" class="note" ${res ? '' : 'hidden'}>${esc(res || '')}</p></div>
  <p class="hint">Если после этого не открывается, установите весь комплект с официальной страницы (там есть и третий сертификат 2024 года): <a href="${CERT.page}" target="_blank" rel="noopener">Госуслуги</a> · <a href="${CERT.moex}" target="_blank" rel="noopener">инструкция биржи</a>. Без установки можно открывать биржу в Яндекс Браузере, но не ярлык на экране «Домой».</p></div>`;
}

export function openWizard(p = platform()) {
  let w = $('certSheet');
  if (!w) { w = document.createElement('div'); w.id = 'certSheet'; w.className = 'sheet'; document.body.appendChild(w); }
  w.hidden = false; w.innerHTML = wizardHtml(p);
  w.querySelector('#cwX').onclick = () => { w.hidden = true; };
  w.querySelector('#cwCheck').onclick = async () => {
    const b = w.querySelector('#cwCheck'), r = w.querySelector('#cwRes');
    b.disabled = true; b.textContent = 'Проверяю…';
    await probe();
    const ok = results.moex && results.moex.ok;
    r.hidden = false;
    r.textContent = ok ? 'Готово: Мосбиржа открывается. Откройте «Анализ» и нажмите «Проанализировать всё».' : 'Пока не открывается. Проверьте, что включили доверие корневому сертификату (последний шаг для iPhone), полностью закройте и снова откройте приложение. Если не помогло, адрес может быть закрыт провайдером: акции будут браться из сохранённой копии.';
    b.disabled = false; b.textContent = 'Проверить ещё раз';
  };
}

let dismissed = '';
function banner(msgs) {
  const old = $('netBanner'); if (old) old.remove();
  const sig = msgs.map((m) => m.id).join(',');
  if (!msgs.length || sessionStorage.getItem('netbn') === sig) return;
  const main = document.querySelector('main'); if (!main) return;
  const d = document.createElement('div');
  d.id = 'netBanner'; d.className = 'note'; d.setAttribute('data-nogl', '');
  const cert = msgs.some((m) => m.id === 'moex-cert');
  d.innerHTML = msgs.map((m) => `<p><b>${esc(m.title)}</b> ${esc(m.text)}</p>`).join('') +
    (cert ? '<button class="btn" id="nbCert">Установить сертификаты: пошагово</button>' : '') +
    '<div class="row"><button class="btn sm ghost" id="nbAgain">Проверить снова</button><button class="btn sm ghost" id="nbMore">Подробности</button><button class="mini" id="nbHide">Скрыть</button></div>';
  main.prepend(d);
  if (cert) d.querySelector('#nbCert').onclick = () => openWizard();
  d.querySelector('#nbAgain').onclick = () => { d.querySelector('#nbAgain').textContent = 'Проверяю…'; probe(); };
  d.querySelector('#nbMore').onclick = openPanel;
  d.querySelector('#nbHide').onclick = () => { sessionStorage.setItem('netbn', sig); d.remove(); };
  dismissed = sig;
}

function render() {
  banner(verdict(results));
  const b = $('netBtn');
  if (b) { const bad = TARGETS.some((t) => results[t.id] && !results[t.id].ok); b.textContent = bad ? '📶!' : '📶'; b.title = bad ? 'Есть проблемы со связью: нажмите для подробностей' : 'Связь в порядке'; }
  const p = $('netSheet'); if (p && !p.hidden) fillPanel();
}

function fillPanel() {
  const p = $('netSheet'), sh = window.IGShare;
  const rows = TARGETS.filter((t) => results[t.id]).map((t) => { const r = results[t.id]; return `<tr><td>${esc(t.name)}</td><td>${r.ok ? '<span class="good">открывается</span> · ' + r.ms + ' мс' : '<span class="bad">' + (r.kind === 'timeout' ? 'нет ответа 6 с' : 'отказ ' + r.ms + ' мс') + '</span>'}</td></tr>`; }).join('');
  const share = sh ? `<h3>Копия рынков для других устройств</h3><p class="hint">Если на этом устройстве всё открывается (например, с VPN), отправьте копию в таблицу: остальные устройства будут брать данные оттуда. Нужен вход в аккаунт с облаком.</p>${Object.entries(sh.KINDS).map(([k, n]) => `<div class="chip"><span>${esc(n)}<small>${esc(sh.last(k))}</small></span><button class="mini" data-share="${k}">Отправить</button></div>`).join('')}<p class="hint" id="shMsg"></p>` : '';
  p.innerHTML = `<div class="panel" style="max-width:620px"><div class="sh-head"><h2>Проверка связи</h2><button class="mini" id="nsX">Закрыть</button></div><p class="hint">${when ? 'Проверено ' + new Date(when).toLocaleTimeString('ru-RU') : 'Проверка ещё не выполнялась'}. Проверяется, открываются ли источники с этой сети. «Отказ» за доли секунды обычно значит блокировку или ошибку сертификата, «нет ответа» перегрузку канала. Строка про страницы приложения может показывать кэш и не говорит о наличии сети.</p><div class="scroll"><table>${rows}</table></div><div class="row"><button class="btn sm" id="nsAgain">Проверить снова</button><button class="btn sm ghost" id="nsCopy">Скопировать отчёт</button><button class="btn sm ghost" id="nsCert">Сертификаты Мосбиржи</button></div>${share}</div>`;
  p.querySelector('#nsX').onclick = () => { p.hidden = true; };
  p.querySelector('#nsCert').onclick = () => { p.hidden = true; openWizard(); };
  p.querySelector('#nsAgain').onclick = () => { p.querySelector('#nsAgain').textContent = 'Проверяю…'; probe(); };
  p.querySelector('#nsCopy').onclick = async () => { const t = report(); try { await navigator.clipboard.writeText(t); p.querySelector('#nsCopy').textContent = 'Скопировано'; } catch { prompt('Скопируйте отчёт:', t); } };
  p.querySelectorAll('[data-share]').forEach((b) => { b.onclick = async () => { const m = p.querySelector('#shMsg'); b.disabled = true; try { const r = await sh.shareKind(b.dataset.share, (t) => { m.textContent = t; }); m.textContent = `Готово: ${sh.KINDS[b.dataset.share]}, отправлено ${r.tickers} бумаг.`; fillPanel(); } catch (e) { m.textContent = 'Не получилось: ' + e.message; b.disabled = false; } }; });
}

export function openPanel() {
  let p = $('netSheet');
  if (!p) { p = document.createElement('div'); p.id = 'netSheet'; p.className = 'sheet'; document.body.appendChild(p); }
  p.hidden = false; fillPanel();
  if (!when) probe();
}

function mount() {
  const head = document.querySelector('header');
  if (!head || $('netBtn')) return;
  const b = document.createElement('button');
  b.id = 'netBtn'; b.className = 'mini'; b.textContent = '📶'; b.title = 'Проверка связи';
  head.insertBefore(b, $('theme') || null);
  b.onclick = openPanel;
}

mount();
setTimeout(() => probe(), 600);
window.addEventListener('online', () => probe());
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - when > 180000) probe(); });
window.IGNet = { probe, status, reachable, report, openPanel, openWizard };
