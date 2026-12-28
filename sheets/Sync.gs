// InvestGlass: синхронизация между устройствами с версиями ключей. Отдельный файл проекта Apps Script (рядом с Code.gs).
// Подключение: оба файла (Code.gs и Sync.gs) должны лежать в одном проекте Apps Script. doPost в Code.gs сам направляет сюда действия sync, ping, pw и drop.
// Данные пользователя лежат на листе Data: name, key, part, value, rev. rev это номер изменения ключа, общий счётчик пользователя хранится в Users, колонка version.
// Устройство передаёт, на какой версии ключа оно основано. Если на сервере версия ключа выше, запись не принимается, а сервер возвращает свежее значение (конфликт).
// Секретные ключи (SECRET_KEYS в Code.gs) не принимаются и не отдаются. Запись листа Data идёт через writeData_ (Code.gs): с проверкой и копией Data_backup.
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
    var all = dataSheet_().getDataRange().getValues(), rows = [], keysRev = {}, parts = {};
    for (i = 1; i < all.length; i++) {
      if (isSecretKey_(all[i][1])) continue;
      rows.push([String(all[i][0]), String(all[i][1]), String(all[i][2]), String(all[i][3]), String(all[i][4] || '')]);
    }
    if (q.a === 'drop') {
      var rest = rows.filter(function (r) { return r[0] !== n; });
      writeData_(rest);
      U.deleteRow(row);
      return { ok: true };
    }
    rows.forEach(function (r) { if (r[0] === n) keysRev[r[1]] = Number(r[4]) || 0; });
    var d = q.d || {}, bk = q.bk || {}, since = Number(q.since) || 0, applied = {}, conflicts = {}, write = [];
    Object.keys(d).forEach(function (k) {
      if (isSecretKey_(k)) return;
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
      writeData_(rows);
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

// Обнуление: запустите вручную один раз в редакторе. Очищает листы Users и Data (все аккаунты и их данные), остальные листы не трогает.
// Перед этим копия последней версии Data остаётся на листе Data_backup, если он есть.
function wipeAll() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ['Users', 'Data'].forEach(function (nm) {
    var s = ss.getSheetByName(nm);
    if (s && s.getLastRow() > 1) s.deleteRows(2, s.getLastRow() - 1);
  });
  CacheService.getScriptCache().removeAll(['news_v1', 'pubfx']);
  return 'готово: аккаунты и данные удалены';
}
