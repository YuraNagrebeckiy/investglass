// Подсказки при проблемах с подключением: сертификат Минцифры для Мосбиржи и VPN для OKX.
// Модуль не имеет права ломать приложение: всё внутри try.
try {
  const HOURS3 = 3 * 3600e3;
  const st = {};
  let timer = 0;
  const platform = () => {
    const u = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/.test(u)) return 'android';
    if (/Windows/.test(u)) return 'win';
    if (/Mac/.test(u)) return 'mac';
    return 'other';
  };
  const STEPS = {
    ios: ['Откройте в Safari ссылку gosuslugi.ru/crt и скачайте профиль сертификата.', 'Настройки: вверху «Профиль загружен», нажмите «Установить» и введите код-пароль.', 'Настройки, Основные, Об этом устройстве, Доверие сертификатам: включите переключатель. Без этого шага сертификат не работает.', 'Закройте и снова откройте приложение.'],
    android: ['Откройте gosuslugi.ru/crt в браузере и скачайте корневой сертификат.', 'Настройки, Безопасность, Шифрование и учётные данные, Установить сертификат, Сертификат ЦА (названия зависят от модели).', 'Выберите скачанный файл и подтвердите, затем перезапустите браузер.'],
    win: ['Скачайте сертификаты на gosuslugi.ru/crt.', 'Откройте файл, «Установить сертификат», «Локальный компьютер», «Доверенные корневые центры сертификации».', 'Перезапустите браузер.'],
    mac: ['Скачайте файл на gosuslugi.ru/crt и откройте его: сертификат добавится в «Связку ключей».', 'Дважды нажмите на сертификат, раскройте «Доверие» и выберите «Всегда доверять».', 'Перезапустите браузер.'],
    other: ['Откройте gosuslugi.ru/crt и следуйте инструкции для вашей системы.'],
  };
  const css = document.createElement('style');
  css.textContent = '#ngBox{position:fixed;left:10px;right:10px;bottom:max(10px,env(safe-area-inset-bottom));z-index:70;max-width:560px;margin:0 auto;padding:14px 16px;border-radius:20px;background:var(--sheet);border:1px solid var(--field-b);box-shadow:var(--shadow);font-size:13px;color:var(--txt)}#ngBox p{margin:4px 0}#ngBox ol{margin:6px 0 6px 18px;padding:0}#ngBox .row{margin-top:8px;gap:8px}';
  document.head.appendChild(css);

  const hidden = (k) => Date.now() - (+localStorage.getItem('netguide_hide_' + k) || 0) < HOURS3;
  const msgFor = () => {
    const out = [];
    const m = st['iss.moex.com'];
    if (m && !hidden('moex')) out.push({ k: 'moex', cert: true, t: m.kind === 'relay' ? 'Мосбиржа не открывается напрямую с этого устройства, данные пришли через шлюз таблицы. Частая причина: нет сертификата Минцифры, который биржа теперь использует.' : 'Мосбиржа недоступна с этого устройства. Частая причина: нет сертификата Минцифры, который биржа теперь использует. Пока показаны сохранённые данные, если они есть.' });
    const o = st['www.okx.com'];
    if (o && !hidden('okx')) out.push({ k: 'okx', cert: false, t: o.kind === 'relay' ? 'OKX закрыт на этом подключении: цены идут через шлюз таблицы, с задержкой и без живого потока.' : 'OKX недоступен на этом подключении. Включите VPN для крипты или откройте приложение на устройстве, где OKX работает: оно отправит копию в таблицу. Пока показаны сохранённые данные, если они есть.' });
    return out;
  };
  const draw = () => {
    timer = 0;
    const list = msgFor();
    let box = document.getElementById('ngBox');
    if (!list.length) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.id = 'ngBox'; box.setAttribute('data-nogl', ''); document.body.appendChild(box); }
    const cert = list.some((x) => x.cert);
    box.innerHTML = list.map((x) => '<p></p>').join('') + (cert ? '<div id="ngSteps" hidden><b>Как установить сертификат (по инструкции биржи):</b><ol></ol><p class="hint">Сертификаты выпускает Минцифры, скачивайте их только с Госуслуг. Установленный корневой сертификат означает, что вы доверяете этому центру подтверждать подлинность сайтов: решение за вами.</p></div>' : '') + '<div class="row"><button class="mini" id="ngX">Скрыть на 3 часа</button>' + (cert ? '<button class="btn sm" id="ngHow">Как исправить</button><a class="btn sm ghost" id="ngGo" href="https://www.gosuslugi.ru/crt" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:inline-flex;align-items:center">Скачать сертификат</a>' : '') + '<button class="mini" id="ngRe">Проверить снова</button></div>';
    box.querySelectorAll('p').forEach((p, i) => { if (list[i]) p.textContent = list[i].t; });
    const ol = box.querySelector('ol');
    if (ol) STEPS[platform()].forEach((s) => { const li = document.createElement('li'); li.textContent = s; ol.appendChild(li); });
    box.querySelector('#ngX').onclick = () => { list.forEach((x) => localStorage.setItem('netguide_hide_' + x.k, String(Date.now()))); box.remove(); };
    box.querySelector('#ngRe').onclick = () => location.reload();
    const how = box.querySelector('#ngHow');
    if (how) how.onclick = () => { box.querySelector('#ngSteps').hidden = !box.querySelector('#ngSteps').hidden; };
  };
  window.addEventListener('ig:net', (e) => {
    const d = e.detail;
    if (!d || !d.host) return;
    if (d.stage === 'direct') { if (!st[d.host] || st[d.host].kind !== 'relay') st[d.host] = d; } else st[d.host] = d;
    clearTimeout(timer); timer = setTimeout(draw, 1200);
  });
} catch (e) { /* подсказки необязательны */ }
