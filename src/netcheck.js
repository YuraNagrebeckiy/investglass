import { net, reset, mark } from './data/net.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HOST = { okx: 'openapi.okx.com', okx2: 'www.okx.com', moex: 'iss.moex.com' };

export const TARGETS = [
  { id: 'okx', name: 'OKX (openapi.okx.com)', url: 'https://openapi.okx.com/api/v5/public/time' },
  { id: 'okx2', name: 'OKX (www.okx.com)', url: 'https://www.okx.com/api/v5/public/time' },
  { id: 'bnb', name: 'Binance (данные)', url: 'https://data-api.binance.vision/api/v3/ping' },
  { id: 'moex', name: 'Мосбиржа (iss.moex.com)', url: 'https://iss.moex.com/iss/engines.json?iss.meta=off' },
  { id: 'cbr', name: 'Курсы ЦБ', url: 'https://www.cbr-xml-daily.ru/daily_json.js' },
  { id: 'cdn', name: 'Библиотека графиков (jsDelivr)', url: 'https://cdn.jsdelivr.net/npm/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js', method: 'HEAD' },
  { id: 'gh', name: 'Страницы приложения', url: 'sw.js' },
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
    await fetch(t.url, { mode: 'no-cors', cache: 'no-store', method: t.method || 'GET', signal: c.signal });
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
export function verdict(r) {
  const msgs = [], ok = (id) => !!(r[id] && r[id].ok), has = (id) => !!r[id];
  const netOk = ['cbr', 'cdn', 'gh', 'sheet'].some(ok);
  if (!netOk) return [{ id: 'offline', title: 'Нет связи или она очень слабая.', text: 'Приложение покажет последние сохранённые на устройстве данные и подключится, когда сеть появится.' }];
  if (has('moex') && !ok('moex')) {
    msgs.push(r.moex.kind === 'fail'
      ? { id: 'moex-cert', title: 'Мосбиржа не открывается с этой сети.', text: 'Чаще всего так бывает, когда на устройстве не установлены сертификаты Минцифры, которые теперь использует биржа, или адрес закрыт провайдером. Акции и фонды пока берутся из копии в таблице.' }
      : { id: 'moex-slow', title: 'Мосбиржа не отвечает.', text: 'Возможна перегрузка канала или блокировка. Акции и фонды пока берутся из копии в таблице.' });
  }
  if (has('okx') && has('okx2') && !ok('okx') && !ok('okx2') && !ok('bnb')) msgs.push({ id: 'crypto', title: 'OKX и Binance напрямую недоступны с этой сети.', text: 'Крипта показывается из копии в таблице. Её обновляет устройство, где всё открывается, например при включённом VPN.' });
  if (has('sheet') && !ok('sheet')) msgs.push({ id: 'sheet', title: 'Google Таблица не открывается с этой сети.', text: 'Копии рынков и вход в облако сейчас недоступны.' });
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

const STEPS = '<p><b>iPhone и iPad:</b> 1) откройте в Safari официальную страницу сертификатов и скачайте профиль; 2) «Настройки» → «Профиль загружен» → «Установить»; 3) «Настройки» → «Основные» → «Об этом устройстве» → «Доверие сертификатам» и включите переключатель (без этого шага не заработает); 4) закройте и снова откройте приложение.</p><p><b>Android, Windows, macOS:</b> шаги для вашей системы есть на странице биржи.</p><p class="hint">Автоматически установить сертификат из приложения нельзя: браузеры запрещают это намеренно, иначе любой сайт мог бы подменить защиту соединения. Скачивайте сертификаты только с официальных страниц. Установка корневого сертификата означает, что вы доверяете этому центру: решение за вами. Если не хотите, акции возьмутся из копии в таблице.</p>';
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
    (cert ? '<p><a href="https://www.moex.com/kak-sohranit-dostup-k-servisam-birzhi" target="_blank" rel="noopener">Инструкция биржи</a> · <a href="https://www.gosuslugi.ru/crt" target="_blank" rel="noopener">Сертификаты на Госуслугах</a></p><details><summary>Как установить сертификаты</summary>' + STEPS + '</details>' : '') +
    '<div class="row"><button class="btn sm ghost" id="nbAgain">Проверить снова</button><button class="btn sm ghost" id="nbMore">Подробности</button><button class="mini" id="nbHide">Скрыть</button></div>';
  main.prepend(d);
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
  p.innerHTML = `<div class="panel" style="max-width:620px"><div class="sh-head"><h2>Проверка связи</h2><button class="mini" id="nsX">Закрыть</button></div><p class="hint">${when ? 'Проверено ' + new Date(when).toLocaleTimeString('ru-RU') : 'Проверка ещё не выполнялась'}. Проверяется, открываются ли источники с этой сети. «Отказ» за доли секунды обычно значит блокировку или ошибку сертификата, «нет ответа» перегрузку канала.</p><div class="scroll"><table>${rows}</table></div><div class="row"><button class="btn sm" id="nsAgain">Проверить снова</button><button class="btn sm ghost" id="nsCopy">Скопировать отчёт</button></div>${share}</div>`;
  p.querySelector('#nsX').onclick = () => { p.hidden = true; };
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
window.IGNet = { probe, status, reachable, report, openPanel };
