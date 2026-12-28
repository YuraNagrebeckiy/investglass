// Правки безопасности InvestGlass: точечные замены по якорям. Если якорь не найден и правка ещё не применена, выбрасывается ошибка и ничего не записывается.
export const EDITS = [
 {
  "file": "sheets/Code.gs",
  "type": "rep",
  "label": "doPost: маршрутизация на Sync.gs",
  "from": "dataPut_(Object.assign(q, { k: 'stocks' })) : handle(q);",
  "to": "dataPut_(Object.assign(q, { k: 'stocks' })) : (typeof SYNC_ACTIONS !== 'undefined' && SYNC_ACTIONS[q.a]) ? handleSync_(q) : handle(q);",
  "present": "handleSync_(q) : handle(q)",
  "absent": null
 },
 {
  "file": "sheets/Code.gs",
  "type": "rep",
  "label": "handle: лист Data через dataSheet_",
  "from": "var D = sheet_('Data', ['name', 'key', 'part', 'value']);",
  "to": "var D = dataSheet_();",
  "present": "var D = dataSheet_();",
  "absent": null
 },
 {
  "file": "sheets/Code.gs",
  "type": "rep",
  "label": "load: без секретов",
  "from": "if (String(all[i][0]) === n) { var k = String(all[i][1]);",
  "to": "if (String(all[i][0]) === n && !isSecretKey_(String(all[i][1]))) { var k = String(all[i][1]);",
  "present": "!isSecretKey_(String(all[i][1]))",
  "absent": null
 },
 {
  "file": "sheets/Code.gs",
  "type": "block",
  "label": "отключить save и del",
  "start": "    if (q.a === 'save') {",
  "end": "      U.deleteRow(row);\n      return { ok: true };\n    }\n",
  "to": "    if (q.a === 'save' || q.a === 'del') return { ok: false, err: 'bad' };\n",
  "present": "q.a === 'save' || q.a === 'del'"
 },
 {
  "file": "sheets/Code.gs",
  "type": "rep",
  "label": "вставка безопасной записи",
  "from": "// ---------- Данные пользователей ----------\n",
  "to": "// ---------- Безопасное хранение данных пользователей ----------\n// Секреты (токен Telegram, ключ OpenRouter) живут только на устройстве: на сервер они не принимаются и отсюда не отдаются.\n// Лист Data меняется целиком только через writeData_: новые строки пишутся во временный лист, проверяются чтением, затем листы меняются местами.\n// Предыдущая версия остаётся на листе Data_backup. Если Data пропал на середине замены, dataSheet_() возвращает его из Data_backup.\nvar SECRET_KEYS = ['ig_na_key', 'ig_tg'];\nvar USER_DATA_HEAD = ['name', 'key', 'part', 'value', 'rev'];\nfunction isSecretKey_(k) { return SECRET_KEYS.indexOf(String(k)) >= 0; }\n\nfunction ensureSize_(sh, rows) {\n  var max = sh.getMaxRows();\n  if (max < rows) sh.insertRowsAfter(max, rows - max);\n}\n\nfunction dataSheet_() {\n  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName('Data');\n  if (s) return s;\n  var b = ss.getSheetByName('Data_backup');\n  if (b) { b.setName('Data'); return b; }\n  return sheet_('Data', USER_DATA_HEAD);\n}\n\nfunction writeData_(rows) {\n  var ss = SpreadsheetApp.getActiveSpreadsheet(), n, i, j;\n  var clean = rows.filter(function (r) { return !isSecretKey_(r[1]); }).map(function (r) { return [String(r[0]), String(r[1]), String(r[2]), String(r[3]), String(r[4] === undefined ? '' : r[4])]; });\n  n = clean.length;\n  var stale = ss.getSheetByName('Data_tmp');\n  if (stale) ss.deleteSheet(stale);\n  var tmp = ss.insertSheet('Data_tmp');\n  try {\n    ensureSize_(tmp, n + 1);\n    tmp.getRange(1, 1, n + 1, 5).setNumberFormat('@');\n    tmp.getRange(1, 1, 1, 5).setValues([USER_DATA_HEAD]);\n    if (n) tmp.getRange(2, 1, n, 5).setValues(clean);\n    SpreadsheetApp.flush();\n    var back = tmp.getRange(1, 1, n + 1, 5).getValues();\n    if (back.length !== n + 1) throw new Error('data write verify: rows');\n    for (i = 0; i < n; i++) for (j = 0; j < 5; j++) if (String(back[i + 1][j]) !== clean[i][j]) throw new Error('data write verify: row ' + (i + 2));\n  } catch (e) { try { ss.deleteSheet(tmp); } catch (e2) { /* временный лист уже удалён */ } throw e; }\n  var cur = ss.getSheetByName('Data'), bak = ss.getSheetByName('Data_backup');\n  if (cur) { if (bak) ss.deleteSheet(bak); cur.setName('Data_backup'); }\n  tmp.setName('Data');\n  return n;\n}\n\n// Запустите вручную один раз после обновления скрипта: удаляет из Data и Data_backup секретные ключи, записанные прежними версиями.\nfunction purgeSecrets() {\n  var ss = SpreadsheetApp.getActiveSpreadsheet(), out = { data: 0, backup: 0 }, vals, keep, b;\n  vals = dataSheet_().getDataRange().getValues();\n  keep = vals.slice(1).filter(function (r) { return !isSecretKey_(r[1]); });\n  out.data = vals.length - 1 - keep.length;\n  if (out.data) writeData_(keep);\n  b = ss.getSheetByName('Data_backup');\n  if (b) {\n    vals = b.getDataRange().getValues();\n    keep = vals.slice(1).filter(function (r) { return !isSecretKey_(r[1]); });\n    out.backup = vals.length - 1 - keep.length;\n    if (out.backup) {\n      b.clearContents();\n      ensureSize_(b, keep.length + 1);\n      b.getRange(1, 1, 1, 5).setValues([USER_DATA_HEAD]);\n      if (keep.length) b.getRange(2, 1, keep.length, 5).setValues(keep.map(function (r) { return [String(r[0]), String(r[1]), String(r[2]), String(r[3]), String(r[4] === undefined ? '' : r[4])]; }));\n    }\n  }\n  return JSON.stringify(out);\n}\n\n// ---------- Данные пользователей ----------\n",
  "present": "function writeData_(rows)",
  "absent": null
 },
 {
  "file": "src/sheetsync.js",
  "type": "rep",
  "label": "импорты",
  "from": "import { LOCAL_KEYS, isPrimary, mayPush } from './engine/devrole.js';",
  "to": "import { LOCAL_KEYS, isPrimary, mayPush } from './engine/devrole.js';\nimport { SECRET_KEYS } from './engine/secrets.js';\nimport { resetPlan, makeBackup, backupName, performReset, declineReset } from './engine/resetguard.js';",
  "present": "./engine/resetguard.js",
  "absent": null
 },
 {
  "file": "src/sheetsync.js",
  "type": "rep",
  "label": "секреты не синхронизируются",
  "from": "const LOCAL = new Set(LOCAL_KEYS);",
  "to": "const LOCAL = new Set([...LOCAL_KEYS, ...SECRET_KEYS]);",
  "present": "...SECRET_KEYS",
  "absent": null
 },
 {
  "file": "src/sheetsync.js",
  "type": "block",
  "label": "resetAll → защищённый сброс",
  "start": "// Метка сброса в config/sheets.json (поле epoch): при смене метки устройство один раз стирает свои аккаунты и данные приложения.\nfunction resetAll(epoch) {",
  "end": "  location.reload();\n}\n",
  "to": "// Метка сброса в config/sheets.json (поле epoch): при смене метки данные устройства удаляются только после скачивания резервной копии и явного подтверждения (engine/resetguard.js).\nconst rawStore = () => { const st = raw(), keys = rawKeys(); return { keys: () => keys, get: st.get, set: st.set, rm: st.rm, done: st.done }; };\nfunction guardPlan(epoch) { const st = rawStore(), p = resetPlan(st, epoch); st.done(); return p; }\nfunction askReset(epoch, count) {\n  if (document.getElementById('rsGate')) return;\n  const st = rawStore(), ok = { downloaded: false, confirmed: false };\n  const g = document.createElement('div'); g.id = 'rsGate';\n  g.style.cssText = 'position:fixed;inset:0;z-index:400;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(0,0,0,.6);overflow:auto';\n  g.innerHTML = `<div class=\"panel\" style=\"max-width:460px;background:var(--bg1,#fff);color:inherit;padding:16px;border-radius:14px\"><h2>Требуется сброс данных</h2><p>Изменилась метка сброса. На этом устройстве найдено записей: <b>${count}</b> (аккаунты, журнал, подборки, настройки). Сейчас ничего не удалено.</p><p class=\"warn\">Файл резервной копии содержит данные открытым текстом, в том числе токены и ключи. Храните его в надёжном месте.</p><div class=\"row\"><button class=\"btn sm\" id=\"rsDl\">Скачать резервную копию</button></div><label class=\"chk\"><input type=\"checkbox\" id=\"rsOk\" disabled> Я сохранил файл и согласен удалить данные этого устройства</label><div class=\"row\"><button class=\"btn sm ghost\" id=\"rsDel\" disabled>Удалить данные</button><button class=\"btn sm\" id=\"rsKeep\">Оставить данные, ничего не удалять</button></div><p class=\"hint\" id=\"rsMsg\"></p></div>`;\n  document.body.appendChild(g);\n  const q = (id) => g.querySelector('#' + id), upd = () => { ok.confirmed = q('rsOk').checked; q('rsDel').disabled = !(ok.downloaded && ok.confirmed); };\n  q('rsDl').onclick = () => {\n    try {\n      const b = makeBackup(st), url = URL.createObjectURL(new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' })), a = document.createElement('a');\n      a.href = url; a.download = backupName(); document.body.appendChild(a); a.click(); a.remove();\n      setTimeout(() => URL.revokeObjectURL(url), 10000);\n      ok.downloaded = true; q('rsOk').disabled = false; q('rsMsg').textContent = 'Файл скачан (записей: ' + b.count + '). Проверьте, что он сохранился.';\n    } catch (e) { q('rsMsg').textContent = 'Не удалось создать копию: ' + e.message + '. Данные не удалены.'; }\n  };\n  q('rsOk').onchange = upd;\n  q('rsDel').onclick = () => {\n    const r = performReset(st, epoch, ok);\n    if (!r.done) { q('rsMsg').textContent = 'Нужны скачанная копия и подтверждение.'; return; }\n    st.done(); sessionStorage.removeItem('auth_session'); sessionStorage.removeItem('cloud_tok'); location.reload();\n  };\n  q('rsKeep').onclick = () => { declineReset(st, epoch); st.done(); location.reload(); };\n}\n",
  "present": "function askReset("
 },
 {
  "file": "src/sheetsync.js",
  "type": "rep",
  "label": "вызов сброса",
  "from": "if (cfg && cfg.epoch) { const st = raw(), cur = st.get('cloud_epoch'); st.done(); if (cur !== cfg.epoch) { resetAll(cfg.epoch); return; } }",
  "to": "if (cfg && cfg.epoch) { const plan = guardPlan(cfg.epoch); if (plan.action === 'ask') { askReset(cfg.epoch, plan.count); return; } }",
  "present": "guardPlan(cfg.epoch)",
  "absent": null
 },
 {
  "file": "src/newsai.js",
  "type": "rep",
  "label": "комментарий",
  "from": "Ключ OpenRouter по умолчанию хранится в аккаунте (ключ ig_na_key синхронизируется между устройствами), по желанию только на этом устройстве (na_key).",
  "to": "Ключ OpenRouter хранится только на этом устройстве (na_key) и в облако не уходит.",
  "present": "и в облако не уходит.",
  "absent": null
 },
 {
  "file": "src/newsai.js",
  "type": "rep",
  "label": "импорт",
  "from": "import { lastRun } from './engine/scan.js';",
  "to": "import { lastRun } from './engine/scan.js';\nimport { migrateSecrets } from './engine/secrets.js';",
  "present": "import { migrateSecrets }",
  "absent": null
 },
 {
  "file": "src/newsai.js",
  "type": "rep",
  "label": "cfg: cloud false",
  "from": "const cfg = () => ({ ...DEFAULTS, cloud: true, ...rd('na_cfg', {}), paid: false });",
  "to": "const cfg = () => ({ ...DEFAULTS, ...rd('na_cfg', {}), cloud: false, paid: false });",
  "present": "cloud: false, paid: false",
  "absent": null
 },
 {
  "file": "src/newsai.js",
  "type": "block",
  "label": "setKey только локально",
  "start": "function setKey(v, cloud = cfg().cloud) {",
  "end": "\n}\n",
  "to": "function setKey(v) { localStorage.setItem('na_key', v); localStorage.removeItem('ig_na_key'); }\n",
  "present": "function setKey(v) {"
 },
 {
  "file": "src/newsai.js",
  "type": "rep",
  "label": "текст про аккаунт",
  "from": "${c.cloud ? 'Ключ хранится в вашем аккаунте и подтягивается на других устройствах после входа под тем же именем (в Google Таблице, как и остальные данные аккаунта).' : 'Ключ хранится только на этом устройстве.'}",
  "to": "Ключ хранится только на этом устройстве.",
  "present": null,
  "absent": "хранится в вашем аккаунте"
 },
 {
  "file": "src/newsai.js",
  "type": "rep",
  "label": "переключатель",
  "from": "<label><input type=\"checkbox\" id=\"naCloud\"${c.cloud ? ' checked' : ''}> Хранить ключ в аккаунте (один раз на все устройства)</label>",
  "to": "",
  "present": null,
  "absent": "id=\"naCloud\""
 },
 {
  "file": "src/newsai.js",
  "type": "rep",
  "label": "применить: без cloud (1)",
  "from": "    const cloud = q('naCloud').checked, k = getKey();\n    if (k && cloud !== cfg().cloud) setKey(k, cloud);\n",
  "to": "",
  "present": null,
  "absent": "q('naCloud')"
 },
 {
  "file": "src/newsai.js",
  "type": "rep",
  "label": "применить: без cloud (2)",
  "from": "{ ...cfg(), cloud, enabled:",
  "to": "{ ...cfg(), enabled:",
  "present": null,
  "absent": "cfg(), cloud, enabled"
 },
 {
  "file": "src/newsai.js",
  "type": "rep",
  "label": "перенос ключа",
  "from": "if (cfg().cloud && !localStorage.getItem('ig_na_key') && localStorage.getItem('na_key')) setKey(localStorage.getItem('na_key'), true);",
  "to": "migrateSecrets(localStorage);",
  "present": "migrateSecrets(localStorage);",
  "absent": null
 },
 {
  "file": "src/tgnotify.js",
  "type": "rep",
  "label": "комментарий",
  "from": "Токен бота по умолчанию хранится в аккаунте (ключ ig_tg), по желанию только на этом устройстве (tg_cfg).",
  "to": "Токен бота хранится только на этом устройстве (tg_cfg) и в облако не уходит.",
  "present": "в облако не уходит.",
  "absent": null
 },
 {
  "file": "src/tgnotify.js",
  "type": "rep",
  "label": "импорт",
  "from": "import { svgToPng } from './chartimg.js';",
  "to": "import { svgToPng } from './chartimg.js';\nimport { migrateSecrets } from './engine/secrets.js';",
  "present": "import { migrateSecrets }",
  "absent": null
 },
 {
  "file": "src/tgnotify.js",
  "type": "rep",
  "label": "cfg: только tg_cfg",
  "from": "const cfg = () => ({ ...TG_DEFAULTS, ...(rd('ig_tg') || rd('tg_cfg') || {}) });",
  "to": "const cfg = () => ({ ...TG_DEFAULTS, ...(rd('tg_cfg') || rd('ig_tg') || {}), cloud: false });",
  "present": "rd('tg_cfg') || rd('ig_tg')",
  "absent": null
 },
 {
  "file": "src/tgnotify.js",
  "type": "block",
  "label": "save только локально",
  "start": "function save(c) {",
  "end": "\n}\n",
  "to": "function save(c) { try { localStorage.setItem('tg_cfg', JSON.stringify({ ...c, cloud: false })); localStorage.removeItem('ig_tg'); } catch { /* нет места */ } }\n",
  "present": "JSON.stringify({ ...c, cloud: false })"
 },
 {
  "file": "src/tgnotify.js",
  "type": "rep",
  "label": "текст про аккаунт",
  "from": "${c.cloud ? 'Токен хранится в вашем аккаунте и подтягивается на других устройствах (в Google Таблице, как и остальные данные аккаунта).' : 'Токен хранится только на этом устройстве.'}",
  "to": "Токен хранится только на этом устройстве.",
  "present": null,
  "absent": "хранится в вашем аккаунте"
 },
 {
  "file": "src/tgnotify.js",
  "type": "rep",
  "label": "переключатель",
  "from": "<label><input type=\"checkbox\" id=\"tgCl\"${c.cloud ? ' checked' : ''}> Хранить в аккаунте</label>",
  "to": "",
  "present": null,
  "absent": "id=\"tgCl\""
 },
 {
  "file": "src/tgnotify.js",
  "type": "rep",
  "label": "чтение формы",
  "from": "service: $('tgSv').checked, cloud: $('tgCl').checked });",
  "to": "service: $('tgSv').checked, cloud: false });",
  "present": null,
  "absent": "$('tgCl')"
 },
 {
  "file": "src/tgnotify.js",
  "type": "rep",
  "label": "перенос токена",
  "from": "if (typeof document !== 'undefined') {\n  if (!watchToasts())",
  "to": "if (typeof localStorage !== 'undefined') migrateSecrets(localStorage);\nif (typeof document !== 'undefined') {\n  if (!watchToasts())",
  "present": "typeof localStorage !== 'undefined') migrateSecrets",
  "absent": null
 },
 {
  "file": "src/engine/tgmsg.js",
  "type": "rep",
  "label": "cloud false по умолчанию",
  "from": "service: false, cloud: true };",
  "to": "service: false, cloud: false };",
  "present": "service: false, cloud: false",
  "absent": null
 },
 {
  "file": "sheets/README.md",
  "type": "append",
  "label": "раздел безопасности",
  "to": "\n## Безопасность и резервные копии\n\n- В проект Apps Script нужно вставить оба файла: `Code.gs` и `Sync.gs`. `doPost` сам направляет действия `sync`, `ping`, `pw` и `drop` в `Sync.gs`. Без `Sync.gs` синхронизация между устройствами не работает.\n- Токен Telegram (`ig_tg`) и ключ OpenRouter (`ig_na_key`) не синхронизируются: они хранятся только на устройстве, сервер их не принимает и не отдаёт.\n- После обновления скрипта один раз запустите вручную функцию `purgeSecrets`: она удалит секреты, записанные прежними версиями, с листов `Data` и `Data_backup`. Токен бота и ключ OpenRouter, которые раньше попали в таблицу, лучше перевыпустить: история версий Google Таблицы может хранить старые значения.\n- Лист `Data` меняется через временный лист `Data_tmp` с проверкой. Предыдущая версия остаётся на листе `Data_backup`; если `Data` пропал, он автоматически возвращается из `Data_backup`. Не удаляйте эти листы вручную.\n- Старые действия `save` и `del` отключены: приложение их не использует.\n- Если после смены метки `epoch` в `config/sheets.json` приложение предлагает сбросить данные, оно сначала просит скачать резервную копию и подтвердить удаление. Без подтверждения ничего не удаляется.\n",
  "present": "## Безопасность и резервные копии"
 }
];

const isDone = (t, e) => (e.present ? t.includes(e.present) : e.absent ? !t.includes(e.absent) : false);

export function applyEdits(text, edits, file = '?') {
  let t = text;
  for (const e of edits) {
    if (isDone(t, e)) continue;
    if (e.type === 'append') { t = t.replace(/\s*$/, '\n') + e.to; continue; }
    if (e.type === 'block') {
      const a = t.indexOf(e.start);
      if (a < 0) throw new Error(`${file}: не найден якорь «${e.label}»`);
      const b = t.indexOf(e.end, a);
      if (b < 0) throw new Error(`${file}: не найден конец блока «${e.label}»`);
      t = t.slice(0, a) + e.to + t.slice(b + e.end.length);
      continue;
    }
    const n = t.split(e.from).length - 1;
    if (n === 0) throw new Error(`${file}: не найден якорь «${e.label}»`);
    if (n > 1) throw new Error(`${file}: якорь «${e.label}» найден ${n} раза`);
    t = t.replace(e.from, () => e.to);
  }
  return t;
}
export const filesOf = () => [...new Set(EDITS.map((e) => e.file))];
export const patchFile = (file, text) => applyEdits(text, EDITS.filter((e) => e.file === file), file);
