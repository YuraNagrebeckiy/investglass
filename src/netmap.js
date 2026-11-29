// Карта доступности: что открывается с этого устройства и почему нет. Также инструкция по сертификатам Минцифры.
import { resetNet, routeInfo } from './data/net.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (d) => new Date(d).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });

async function targets() {
  const t = [
    ['okx1', 'OKX, адрес openapi.okx.com', 'https://openapi.okx.com/api/v5/public/time'],
    ['okx2', 'OKX, адрес www.okx.com', 'https://www.okx.com/api/v5/public/time'],
    ['bnb', 'Binance (рыночные данные)', 'https://data-api.binance.vision/api/v3/ping'],
    ['byb', 'Bybit', 'https://api.bybit.com/v5/market/time'],
    ['moex', 'Мосбиржа', 'https://iss.moex.com/iss/engines.json?iss.meta=off'],
    ['cbr', 'Курсы ЦБ (зеркало)', 'https://www.cbr-xml-daily.ru/daily_json.js'],
    ['cdn1', 'Библиотека графиков (jsDelivr)', 'https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js'],
    ['cdn2', 'Библиотека графиков (unpkg)', 'https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js'],
  ];
  const c = await fetch('config/sheets.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (c && c.url) t.push(['tbl', 'Ваша Google Таблица', c.url + '?a=pub']);
  return t;
}

async function probe(url) {
  const t0 = performance.now(), el = () => Math.round(performance.now() - t0);
  const one = async (mode, ms) => {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try { const r = await fetch(url, { mode, cache: 'no-store', signal: c.signal }); return { ok: true, status: r.status, ms: el() }; } catch (e) { return { ok: false, timeout: e.name === 'AbortError', ms: el() }; } finally { clearTimeout(t); }
  };
  const a = await one('cors', 8000);
  if (a.ok) return a.status < 400 ? { cls: 'ok', ms: a.ms, note: 'открывается' } : { cls: 'http', ms: a.ms, note: 'сервер ответил ошибкой ' + a.status };
  const b = await one('no-cors', 6000);
  if (b.ok) return { cls: 'cors', ms: a.ms, note: 'сервер достижим, но браузер не отдаёт данные приложению (ограничение CORS или перехват провайдером)' };
  return a.timeout ? { cls: 'timeout', ms: a.ms, note: 'нет ответа за 8 с: канал перегружен или адрес закрыт' } : { cls: 'dead', ms: a.ms, note: 'соединение сразу оборвано: адрес закрыт провайдером, сертификат не принят или нет DNS' };
}

function verdict(r) {
  const ok = (k) => r[k] && r[k].cls === 'ok', bad = (k) => !r[k] || r[k].cls !== 'ok';
  const out = [];
  const crypto = bad('okx1') && bad('okx2') && bad('bnb') && bad('byb');
  if (!navigator.onLine) out.push('Устройство офлайн: проверьте Wi‑Fi или мобильный интернет.');
  else if (['moex', 'cbr', 'cdn1', 'cdn2', 'tbl'].every((k) => !r[k] || bad(k)) && crypto) out.push('Ничего не открывается: вероятно, канал лежит целиком. Попробуйте другой интернет.');
  else {
    if (crypto) out.push(ok('tbl') ? 'Криптобиржи с этого подключения закрыты, но таблица открывается: крипта будет браться через шлюз таблицы (после входа в аккаунт) или из копии с другого устройства. Можно также включить VPN.' : 'Криптобиржи закрыты, и таблица не открывается: нужен VPN или другая сеть.');
    else if (bad('okx1') && ok('okx2')) out.push('На OKX работает только адрес www.okx.com: приложение само выберет рабочий.');
    if (bad('moex') && (ok('cbr') || ok('cdn1') || ok('tbl'))) out.push('Мосбиржа закрыта, а другие сайты открываются. Если в Safari при открытии iss.moex.com браузер просит подтвердить сертификат, причина в сертификатах Минцифры: инструкция ниже.');
    if (bad('tbl') && r.tbl) out.push('Таблица недоступна: вход, шлюз и копии рынков с этого устройства не будут работать.');
    if (bad('cdn1') && bad('cdn2')) out.push('Библиотека графиков не загрузится: окно актива будет без графика.');
  }
  if (!out.length) out.push('Всё основное открывается с этого подключения.');
  return out;
}

async function run(box) {
  box.innerHTML = '<p class="hint">Проверяю адреса с вашего устройства, это займёт до 15 с…</p>';
  const list = await targets(), res = {};
  await Promise.all(list.map(async ([k, , u]) => { res[k] = await probe(u); }));
  const rows = list.map(([k, n]) => ({ n, ...res[k] }));
  const v = verdict(res), vpn = navigator.connection ? (navigator.connection.effectiveType || '') : '';
  const report = `Карта доступности ${fmt(Date.now())}${vpn ? ', сеть ' + vpn : ''}\n` + rows.map((r) => `${r.cls === 'ok' ? 'OK ' : 'НЕТ'} ${r.n}: ${r.note} (${r.ms} мс)`).join('\n') + '\n' + v.join('\n');
  box.innerHTML = `<table>${rows.map((r) => `<tr><td><i class="dot ${r.cls === 'ok' ? 'green' : r.cls === 'cors' || r.cls === 'http' ? 'yellow' : 'red'}"></i> ${esc(r.n)}</td><td>${esc(r.note)}</td><td>${r.ms} мс</td></tr>`).join('')}</table>
  <ul class="why">${v.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
  <div class="row"><button class="btn sm ghost" id="nmCopy">Скопировать отчёт</button><button class="btn sm ghost" id="nmAgain">Проверить ещё раз</button><button class="btn sm ghost" id="nmReset">Сбросить запомненные маршруты</button></div>`;
  $('nmCopy').onclick = async () => { try { await navigator.clipboard.writeText(report); $('nmCopy').textContent = 'Скопировано'; } catch { $('nmCopy').textContent = 'Не удалось скопировать'; } };
  $('nmAgain').onclick = () => run(box);
  $('nmReset').onclick = () => { resetNet(); $('nmReset').textContent = 'Сброшено'; };
}

const CERT = `<details><summary><b>Сертификаты Минцифры для Мосбиржи</b></summary>
<p class="hint">Сайты и API Московской биржи переходят на сертификаты Национального удостоверяющего центра Минцифры. Если их нет на устройстве, браузер показывает «Подключение не защищено», а приложение не получает данные.</p>
<p class="note">Приложение не может установить сертификат само: браузеры намеренно запрещают сайтам менять список доверенных центров, иначе любой сайт мог бы подделать банк. Устанавливается один раз на каждом устройстве. Скачивайте файлы только с Госуслуг или сайта биржи. Установка корневого сертификата значит, что вы доверяете этому центру, решение за вами.</p>
<p><b>iPhone и iPad.</b> 1) В Safari откройте gosuslugi.ru/crt и скачайте корневой сертификат (и выпускающий, если предложат). 2) Настройки: вверху «Профиль загружен», затем «Установить». 3) Настройки → Основные → Об этом устройстве → Доверие сертификатам → включите переключатель (без этого шага сертификат не работает). 4) Закройте и снова откройте приложение.</p>
<p><b>Android.</b> Скачайте файлы сертификатов, затем Настройки → Безопасность → Шифрование и учётные данные → Установить сертификат → Сертификат ЦС (путь в меню зависит от модели).</p>
<p><b>Windows и Mac.</b> Откройте скачанный файл и установите в «Доверенные корневые центры сертификации» (Windows) или в «Связка ключей» с доверием «Всегда доверять» (Mac).</p>
<p class="hint">Полная инструкция биржи: moex.com/kak-sohranit-dostup-k-servisam-birzhi. После установки откройте iss.moex.com в браузере: предупреждения быть не должно.</p></details>`;

function mount() {
  const w = $('cfgData');
  if (!w || $('netmapBox')) return;
  const b = document.createElement('div');
  b.id = 'netmapBox';
  const info = Object.entries(routeInfo()).filter(([, v]) => v && v.best).map(([h, v]) => `${h}: ${v.best}`).join('; ');
  b.innerHTML = `<h3>Проверка путей</h3><p class="hint">Показывает, какие адреса бирж, библиотеки графиков и таблицы открываются с этого устройства, и почему нет. Приложение само выбирает рабочий путь ${info ? `(сейчас: ${esc(info)})` : ''}.</p><button class="btn sm" id="nmGo">Проверить пути</button><div id="nmRes"></div>${CERT}`;
  w.appendChild(b);
  $('nmGo').onclick = () => run($('nmRes'));
}
new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
mount();
