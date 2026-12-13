// InvestGlass: данные пользователей, курсы валют, копии рынков (акции, фонды, крипта) и новости в Google Таблице.
// ГОТОВЫЙ ПОЛНЫЙ ФАЙЛ: выделите весь текст в файле Code.gs в Apps Script, замените его этим текстом и сохраните. Если ранее вы создали отдельный файл Sync, удалите его: всё уже внутри этого файла.
// После замены: запустите функцию wipeAll только если нужно очистить все аккаунты, затем «Развернуть», «Управление развёртываниями», карандаш, «Новая версия», доступ «Все».
// Подробная инструкция: sheets/README.md
var MAX_PART = 40000;
var FX_CODES = ['USD', 'EUR', 'CNY'];
var FX_SHEET = 'Курсы';
var DATA_KINDS = { stocks: ['Акции', 'Акции список'], funds: ['Фонды', 'Фонды список'], crypto: ['Крипта', 'Крипта список'] };
var DATA_HEAD = ['Тикер', 'ТФ', 'Обновлено', 'Свечи JSON: [время, откр, макс, мин, закр, объём]'];
var LIST_HEAD = ['Тикер', 'Название', 'Уровень', 'Цена', 'Оборот', 'Изм. за день %', 'Обновлено', 'Площадка'];
var DATA_TFS = ['1d', '4h', '1h'];

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.a === 'pub') {
    if (p.k === 'news') return json_(newsRead_());
    if (DATA_KINDS[p.k]) return json_(dataRead_(p.k));
    return json_(pubGet_());
  }
  return ContentService.createTextOutput('InvestGlass sync работает');
}

function doPost(e) {
  var out;
  try {
    var q = JSON.parse(e.postData.contents);
    out = q.a === 'pubrefresh' ? refreshFx_(false) : q.a === 'dataput' ? dataPut_(q) : q.a === 'stocksput' ? dataPut_(Object.assign(q, { k: 'stocks' })) : (SYNC_ACTIONS[q.a] ? handleSync_(q) : handle(q));
  } catch (err) { out = { ok: false, err: 'server: ' + err }; }
  return json_(out);
}

function sheet_(name, head) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(name);
  if (!s) { s = ss.insertSheet(name); s.appendRow(head); s.getRange('A:Z').setNumberFormat('@'); }
  return s;
}

function plainSheet_(name, head) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}

function hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

// Проверка имени и ключа пользователя. Пять неверных попыток блокируют имя на 10 минут.
function authUser_(q) {
  var n = String(q.n || '').trim().toLowerCase();
  if (n.length < 2 || n.length > 24 || !q.t) return false;
  var cache = CacheService.getScriptCache(), ck = 'fail:' + n, fails = Number(cache.get(ck)) || 0;
  if (fails >= 5) return false;
  var users = sheet_('Users', ['name', 'hash', 'created', 'version']).getDataRange().getValues(), th = hex_(String(q.t)), i;
  for (i = 1; i < users.length; i++) {
    if (String(users[i][0]) === n) {
      if (String(users[i][1]) === th) { cache.remove(ck); return true; }
      cache.put(ck, String(fails + 1), 600);
      return false;
    }
  }
  return false;
}

// ---------- Копия рынка (акции, фонды, крипта): её присылает устройство, у которого всё открывается ----------
// Листы «<Рынок> список» (тикер, название, цена) и «<Рынок>» (по строке на тикер и таймфрейм, свечи в JSON).

function dataRead_(kind) {
  var names = DATA_KINDS[kind], L = plainSheet_(names[1], LIST_HEAD), S = plainSheet_(names[0], DATA_HEAD);
  var lv = L.getDataRange().getValues(), sv = S.getDataRange().getValues(), list = [], candles = {}, upd = '', i;
  for (i = 1; i < lv.length; i++) {
    if (!lv[i][0]) continue;
    list.push({ id: String(lv[i][0]), name: String(lv[i][1]), board: String(lv[i][7] || 'TQBR'), level: Number(lv[i][2]) || null, price: Number(lv[i][3]), vol: Number(lv[i][4]) || 0, chg24: Number(lv[i][5]) || 0 });
    if (String(lv[i][6]) > upd) upd = String(lv[i][6]);
  }
  for (i = 1; i < sv.length; i++) {
    if (!sv[i][0] || !sv[i][3]) continue;
    try { var a = JSON.parse(String(sv[i][3])); if (a && a.length) candles[sv[i][0] + '|' + sv[i][1]] = a; } catch (e) { /* битая строка пропускается */ }
  }
  return { ok: true, kind: kind, updated: upd, list: list, candles: candles };
}

function packCandles_(arr) {
  var a = arr.map(function (k) { return [k[0], +Number(k[1]).toPrecision(8), +Number(k[2]).toPrecision(8), +Number(k[3]).toPrecision(8), +Number(k[4]).toPrecision(8), Math.round(Number(k[5]) || 0)]; });
  var s = JSON.stringify(a);
  while (s.length > 48000 && a.length > 20) { a = a.slice(Math.ceil(a.length / 10)); s = JSON.stringify(a); }
  return s;
}

function dataPut_(q) {
  var kind = String(q.k || ''), names = DATA_KINDS[kind];
  if (!names) return { ok: false, err: 'bad' };
  if (!authUser_(q)) return { ok: false, err: 'auth' };
  var d = q.d || {}, list = d.list, cs = d.candles;
  if (!list || !cs || list.length < 5 || list.length > 150) return { ok: false, err: 'bad' };
  var cache = CacheService.getScriptCache(), rk = 'put:' + String(q.n).toLowerCase() + ':' + kind;
  if (cache.get(rk)) return { ok: false, err: 'rate' };
  var lock = LockService.getDocumentLock();
  lock.waitLock(20000);
  try {
    var old = dataRead_(kind), chk = 0, bad = 0;
    list.forEach(function (s) {
      var tf = cs[s.id] && (cs[s.id]['1d'] ? '1d' : cs[s.id]['4h'] ? '4h' : '');
      var o = tf && old.candles[s.id + '|' + tf], nw = tf && cs[s.id][tf];
      if (o && o.length && nw && nw.length) { chk++; var r = nw[nw.length - 1][4] / o[o.length - 1][4]; if (!(r > 0.6 && r < 1.6)) bad++; }
    });
    if (chk >= 5 && bad > chk / 3) return { ok: false, err: 'sanity' };
    var rows = [], now = new Date().toISOString();
    Object.keys(cs).forEach(function (id) {
      DATA_TFS.forEach(function (tf) {
        if (cs[id][tf] && cs[id][tf].length > 10) rows.push([id, tf, now, packCandles_(cs[id][tf])]);
      });
    });
    if (rows.length < 5) return { ok: false, err: 'bad' };
    var L = plainSheet_(names[1], LIST_HEAD), S = plainSheet_(names[0], DATA_HEAD);
    var lrows = list.map(function (s) { return [s.id, s.name, s.level || '', s.price, s.vol, s.chg24, now, s.board || '']; });
    L.getRange(2, 1, Math.max(L.getMaxRows() - 1, 1), 8).clearContent();
    L.getRange(2, 1, lrows.length, 8).setValues(lrows);
    S.getRange(1, 1, 1, 9).clearContent();
    S.getRange(1, 1, 1, 4).setValues([DATA_HEAD]);
    S.getRange(2, 1, Math.max(S.getMaxRows() - 1, 1), 9).clearContent();
    S.getRange(2, 1, rows.length, 4).setNumberFormat('@');
    S.getRange(2, 1, rows.length, 4).setValues(rows);
    cache.put(rk, '1', 120);
    return { ok: true, updated: now, tickers: list.length, rows: rows.length };
  } finally { lock.releaseLock(); }
}

// ---------- Новости: заголовки из открытых RSS-лент, читаются на серверах Google, кэш 20 минут ----------
var NEWS_FEEDS = [
  ['РБК', 'https://rssexport.rbc.ru/rbcnews/news/30/full.rss', 'ru'],
  ['Коммерсантъ', 'https://www.kommersant.ru/RSS/section-economics.xml', 'ru'],
  ['Интерфакс', 'https://www.interfax.ru/rss.asp', 'ru'],
  ['Cointelegraph', 'https://cointelegraph.com/rss', 'crypto'],
  ['ForkLog', 'https://forklog.com/feed', 'crypto'],
  ['CoinDesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/', 'crypto']
];

function decodeEnt_(s) {
  return String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); })
    .replace(/&laquo;/g, '«').replace(/&raquo;/g, '»').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function tag_(x, name) {
  var m = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i').exec(x);
  return m ? decodeEnt_(m[1]) : '';
}

function parseFeed_(xml, src, grp) {
  var out = [], re = /<item[\s>][\s\S]*?<\/item>/gi, m;
  while ((m = re.exec(xml)) && out.length < 30) {
    var it = m[0], t = tag_(it, 'title'), u = tag_(it, 'link'), ts = Date.parse(tag_(it, 'pubDate') || tag_(it, 'dc:date'));
    if (!t || !/^https?:\/\//.test(u)) continue;
    out.push({ s: src, g: grp, t: t, u: u, d: isFinite(ts) ? Math.floor(ts / 1000) : 0 });
  }
  return out;
}

function newsRead_() {
  var cache = CacheService.getScriptCache(), c = cache.get('news_v1');
  if (c) return JSON.parse(c);
  var reqs = NEWS_FEEDS.map(function (f) { return { url: f[1], muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 InvestGlass' } }; });
  var resp = [];
  try { resp = UrlFetchApp.fetchAll(reqs); } catch (e) { resp = []; }
  var items = [], ok = [], bad = [];
  resp.forEach(function (r, i) {
    var name = NEWS_FEEDS[i][0];
    try {
      var a = r.getResponseCode() === 200 ? parseFeed_(r.getContentText(), name, NEWS_FEEDS[i][2]) : [];
      if (a.length) { ok.push(name); items = items.concat(a); } else bad.push(name);
    } catch (e) { bad.push(name); }
  });
  items.sort(function (a, b) { return b.d - a.d; });
  if (!items.length) { var fail = { ok: false, err: 'ленты не ответили', failed: bad }; try { cache.put('news_v1', JSON.stringify(fail), 60); } catch (e) { /* ignore */ } return fail; }
  var out = { ok: true, updated: new Date().toISOString(), sources: ok, failed: bad, items: items.slice(0, 120) };
  var s = JSON.stringify(out);
  if (s.length > 95000) { out.items = items.slice(0, 70); s = JSON.stringify(out); }
  try { cache.put('news_v1', s, 1200); } catch (e) { /* too big */ }
  return out;
}

// ---------- Курсы валют: обычная таблица на листе «Курсы» в этой же Google Таблице ----------
// Строка = день. Для каждой валюты пять граф: откр, макс, мин, закр, объём. В строке 2 справа указаны источники и время обновления.
// Раз в сутки данные обновляет триггер dailyFx (см. installDaily). Если данные старше 20 часов, их обновит любой запрос приложения.

function fxHead_() {
  var h = ['Дата'];
  FX_CODES.forEach(function (c) { h.push(c + ' откр', c + ' макс', c + ' мин', c + ' закр', c + ' объём'); });
  FX_CODES.forEach(function (c) { h.push('Источник ' + c); });
  h.push('Обновлено');
  return h;
}

function fxSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(FX_SHEET);
  if (!s) {
    s = ss.insertSheet(FX_SHEET);
    var h = fxHead_();
    s.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold');
    s.setFrozenRows(1);
    s.getRange('A:A').setNumberFormat('@');
  }
  return s;
}

function num_(x) { var v = typeof x === 'number' ? x : parseFloat(String(x).replace(',', '.')); return isFinite(v) ? v : null; }

function pubRead_() {
  var S = fxSheet_(), rows = S.getDataRange().getValues(), meta = rows[1] || [], upd = String(meta[19] || ''), data = {};
  FX_CODES.forEach(function (code, ci) {
    var base = 1 + ci * 5, out = [], i;
    for (i = 1; i < rows.length; i++) {
      var c = num_(rows[i][base + 3]);
      if (c === null || rows[i][base + 3] === '') continue;
      var d = rows[i][0];
      if (d instanceof Date) d = Utilities.formatDate(d, 'Europe/Moscow', 'yyyy-MM-dd');
      var t = Math.floor(Date.parse(String(d) + 'T00:00:00+03:00') / 1000);
      if (!t) continue;
      var o = num_(rows[i][base]), h = num_(rows[i][base + 1]), l = num_(rows[i][base + 2]), v = num_(rows[i][base + 4]);
      out.push([t, o === null ? c : o, h === null ? c : h, l === null ? c : l, c, v === null ? 0 : v]);
    }
    out.sort(function (a, b) { return a[0] - b[0]; });
    if (out.length) data[code] = { source: String(meta[16 + ci] || ''), updated: upd, candles: out };
  });
  return { ok: true, updated: upd, data: data };
}

function pubGet_() {
  var cache = CacheService.getScriptCache(), c = cache.get('pubfx');
  if (c) return JSON.parse(c);
  var out = pubRead_();
  try { cache.put('pubfx', JSON.stringify(out), 300); } catch (e) { /* слишком большой для кэша */ }
  return out;
}

function pubWrite_(res) {
  var S = fxSheet_(), cur = pubRead_().data, byDate = {}, src = {}, W = fxHead_().length;
  FX_CODES.forEach(function (code, ci) {
    var use = res[code] || cur[code];
    if (!use) return;
    src[ci] = use.source;
    use.candles.forEach(function (k) {
      var d = new Date((k[0] + 10800) * 1000).toISOString().slice(0, 10);
      (byDate[d] = byDate[d] || {})[ci] = k;
    });
  });
  var dates = Object.keys(byDate).sort(), n = dates.length, now = new Date().toISOString();
  var vals = dates.map(function (d, r) {
    var row = [d];
    FX_CODES.forEach(function (code, ci) { var k = byDate[d][ci]; if (k) row.push(k[1], k[2], k[3], k[4], k[5]); else row.push('', '', '', '', ''); });
    FX_CODES.forEach(function (code, ci) { row.push(r === 0 ? (src[ci] || '') : ''); });
    row.push(r === 0 ? now : '');
    return row;
  });
  S.getRange(2, 1, Math.max(S.getMaxRows() - 1, 1), W).clearContent();
  if (n) {
    S.getRange(2, 1, n, 1).setNumberFormat('@');
    S.getRange(2, 2, n, 15).setNumberFormat('0.0000');
    [6, 11, 16].forEach(function (col) { S.getRange(2, col, n, 1).setNumberFormat('0'); });
    S.getRange(2, 1, n, W).setValues(vals);
  }
}

var CBR_ID = { USD: 'R01235', EUR: 'R01239', CNY: 'R01375' };
function cbrFx_(code) {
  try {
    var to = new Date(), from = new Date(to.getTime() - 430 * 864e5);
    var f = function (d) { return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear(); };
    var resp = UrlFetchApp.fetch('https://www.cbr.ru/scripts/XML_dynamic.asp?date_req1=' + f(from) + '&date_req2=' + f(to) + '&VAL_NM_RQ=' + CBR_ID[code], { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) return null;
    var xml = resp.getContentText(), re = /<Record Date="(\d+)\.(\d+)\.(\d+)"[^>]*>\s*<Nominal>(\d+)<\/Nominal>\s*<Value>([\d,\.]+)<\/Value>/g, m, out = [];
    while ((m = re.exec(xml))) {
      var v = parseFloat(m[5].replace(',', '.')) / Number(m[4]), t = Math.floor(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 9) / 1000);
      out.push([t, v, v, v, v, 0]);
    }
    out.sort(function (a, b) { return a[0] - b[0]; });
    if (out.length < 60) return null;
    return { source: 'официальный курс ЦБ РФ, только закрытие', candles: out.slice(-300) };
  } catch (e) { return null; }
}

var MOEX_FX = {
  USD: [['USDRUBF', 'futures/markets/forts'], ['USDRUB_TOM', 'currency/markets/selt/boards/CETS']],
  EUR: [['EURRUBF', 'futures/markets/forts'], ['EURRUB_TOM', 'currency/markets/selt/boards/CETS']],
  CNY: [['CNYRUBF', 'futures/markets/forts'], ['CNYRUB_TOM', 'currency/markets/selt/boards/CETS']]
};
function moexFx_(code) {
  var from = new Date(Date.now() - 430 * 864e5).toISOString().slice(0, 10), j;
  for (j = 0; j < MOEX_FX[code].length; j++) {
    try {
      var id = MOEX_FX[code][j][0], base = MOEX_FX[code][j][1];
      var resp = UrlFetchApp.fetch('https://iss.moex.com/iss/engines/' + base + '/securities/' + id + '/candles.json?iss.meta=off&interval=24&from=' + from, { muteHttpExceptions: true });
      if (resp.getResponseCode() !== 200) continue;
      var js = JSON.parse(resp.getContentText()), col = js.candles.columns, ix = function (n) { return col.indexOf(n); };
      var out = js.candles.data.map(function (d) { return [Math.floor(Date.parse(String(d[ix('begin')]).replace(' ', 'T') + '+03:00') / 1000), d[ix('open')], d[ix('high')], d[ix('low')], d[ix('close')], d[ix('volume')]]; });
      if (out.length > 60) return { source: id, candles: out.slice(-300) };
    } catch (e) { /* следующий инструмент */ }
  }
  return null;
}

// trigger=true: сначала Мосбиржа, затем ЦБ. trigger=false (запрос приложения): только ЦБ и только если данным больше 20 часов.
function refreshFx_(trigger) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var cur = pubRead_(), age = cur.updated ? Date.now() - Date.parse(cur.updated) : 1e12;
    if (!trigger && age < 20 * 3600e3) return { ok: true, skipped: true, updated: cur.updated };
    var res = {}, any = false;
    FX_CODES.forEach(function (code) {
      var r = trigger ? moexFx_(code) : null;
      if (!r) r = cbrFx_(code);
      if (r) { res[code] = r; any = true; }
    });
    if (!any) return { ok: false, err: 'нет данных ни от Мосбиржи, ни от ЦБ' };
    pubWrite_(res);
    CacheService.getScriptCache().remove('pubfx');
    return { ok: true, updated: new Date().toISOString(), codes: Object.keys(res) };
  } finally { lock.releaseLock(); }
}

function dailyFx() { return refreshFx_(true); }

// Запустите один раз вручную: создаёт ежедневный триггер и сразу обновляет курсы.
function installDaily() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'dailyFx') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyFx').timeBased().everyDays(1).atHour(7).create();
  return dailyFx();
}

// ---------- Данные пользователей (старые действия reg, chk, load; запись и синхронизация идут через handleSync_ ниже) ----------
function handle(q) {
  var n = String(q.n || '').trim().toLowerCase();
  if (n.length < 2 || n.length > 24 || !q.t) return { ok: false, err: 'bad' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var cache = CacheService.getScriptCache(), ck = 'fail:' + n, fails = Number(cache.get(ck)) || 0;
    if (fails >= 5) return { ok: false, err: 'locked' };
    var U = sheet_('Users', ['name', 'hash', 'created', 'version']);
    var D = sheet_('Data', ['name', 'key', 'part', 'value']);
    var users = U.getDataRange().getValues(), row = -1, i;
    for (i = 1; i < users.length; i++) if (String(users[i][0]) === n) { row = i + 1; break; }
    var th = hex_(String(q.t));
    if (row < 0) {
      if (q.a !== 'reg') return { ok: false, err: 'nouser' };
      U.appendRow([n, th, new Date().toISOString(), '']);
      return { ok: true, created: true, ver: '' };
    }
    if (String(users[row - 1][1]) !== th) { cache.put(ck, String(fails + 1), 600); return { ok: false, err: 'auth' }; }
    cache.remove(ck);
    var ver = String(users[row - 1][3] || '');
    if (q.a === 'chk') return { ok: true, ver: ver };
    if (q.a === 'reg') return { ok: true, created: false, ver: ver };
    return { ok: false, err: 'bad' };
  } finally { lock.releaseLock(); }
}

// ================= Синхронизация между устройствами с версиями ключей =================
// Данные пользователя лежат на листе Data: name, key, part, value, rev. rev это номер изменения ключа, общий счётчик пользователя хранится в Users, колонка version.
// Устройство передаёт, на какой версии ключа оно основано. Если на сервере версия ключа выше, запись не принимается и сервер возвращает свежее значение (конфликт).
var SYNC_ACTIONS = { sync: 1, ping: 1, pw: 1, drop: 1 };
var DEL_MARK = '__deleted__';

function handleSync_(q) {
  var n = String(q.n || '').trim().toLowerCase();
  if (n.length < 2 || n.length > 24 || !q.t) return { ok: false, err: 'bad' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var cache = CacheService.getScriptCache(), ck = 'fail:' + n, fails = Number(cache.get(ck)) || 0;
    if (fails >= 5) return { ok: false, err: 'locked' };
    var U = sheet_('Users', ['name', 'hash', 'created', 'version']), users = U.getDataRange().getValues(), row = -1, i;
    for (i = 1; i < users.length; i++) if (String(users[i][0]) === n) { row = i + 1; break; }
    if (row < 0) return { ok: false, err: 'nouser' };
    if (String(users[row - 1][1]) !== hex_(String(q.t))) { cache.put(ck, String(fails + 1), 600); return { ok: false, err: 'auth' }; }
    cache.remove(ck);
    var ver = Number(users[row - 1][3]) || 0;
    if (q.a === 'ping') return { ok: true, ver: ver };
    if (q.a === 'pw') {
      if (!q.t2 || String(q.t2).length < 10) return { ok: false, err: 'bad' };
      U.getRange(row, 2).setValue(hex_(String(q.t2)));
      return { ok: true, ver: ver };
    }
    var D = sheet_('Data', ['name', 'key', 'part', 'value', 'rev']), all = D.getDataRange().getValues(), rows = [], keysRev = {}, parts = {};
    for (i = 1; i < all.length; i++) rows.push([String(all[i][0]), String(all[i][1]), String(all[i][2]), String(all[i][3]), String(all[i][4] || '')]);
    if (q.a === 'drop') {
      var rest = rows.filter(function (r) { return r[0] !== n; });
      writeData_(D, rest);
      U.deleteRow(row);
      return { ok: true };
    }
    rows.forEach(function (r) { if (r[0] === n) keysRev[r[1]] = Number(r[4]) || 0; });
    var d = q.d || {}, bk = q.bk || {}, since = Number(q.since) || 0, applied = {}, conflicts = {}, write = [];
    Object.keys(d).forEach(function (k) {
      var cur = keysRev[k] || 0;
      if (cur > (Number(bk[k]) || 0)) { conflicts[k] = true; return; }
      ver++; applied[k] = ver; write.push(k);
    });
    if (write.length) {
      rows = rows.filter(function (r) { return !(r[0] === n && applied[r[1]]); });
      write.forEach(function (k) {
        var s = d[k] === null ? DEL_MARK : String(d[k]), p = 0;
        do { rows.push([n, k, String(p), s.substr(p * MAX_PART, MAX_PART), String(applied[k])]); p++; } while (p * MAX_PART < s.length);
      });
      writeData_(D, rows);
      U.getRange(row, 4).setValue(String(ver));
    }
    var delta = {}, out = {};
    rows.forEach(function (r) {
      if (r[0] !== n) return;
      var rev = Number(r[4]) || 0, k = r[1];
      if (rev <= since && !conflicts[k]) return;
      if (applied[k]) return;
      (parts[k] = parts[k] || { rev: rev, p: [] }).p.push([Number(r[2]), r[3]]);
    });
    Object.keys(parts).forEach(function (k) {
      var v = parts[k].p.sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; }).join('');
      out[k] = { rev: parts[k].rev, value: v };
    });
    Object.keys(out).forEach(function (k) { if (conflicts[k]) conflicts[k] = out[k]; else delta[k] = out[k]; });
    Object.keys(conflicts).forEach(function (k) { if (conflicts[k] === true) delete conflicts[k]; });
    return { ok: true, ver: ver, applied: applied, conflicts: conflicts, delta: delta };
  } finally { lock.releaseLock(); }
}

function writeData_(D, rows) {
  D.clearContents();
  D.getRange(1, 1, 1, 5).setValues([['name', 'key', 'part', 'value', 'rev']]);
  if (rows.length) { var r = D.getRange(2, 1, rows.length, 5); r.setNumberFormat('@'); r.setValues(rows); }
}

// Обнуление: запустите вручную один раз в редакторе. Очищает листы Users и Data (все аккаунты и их данные), остальные листы не трогает.
function wipeAll() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ['Users', 'Data'].forEach(function (nm) {
    var s = ss.getSheetByName(nm);
    if (s && s.getLastRow() > 1) s.deleteRows(2, s.getLastRow() - 1);
  });
  CacheService.getScriptCache().removeAll(['news_v1', 'pubfx']);
  return 'готово: аккаунты и данные удалены';
}
