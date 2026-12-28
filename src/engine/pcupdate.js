// Связь веб-версии с ПК-версией: обновление ПК одной кнопкой «Полное обновление». Чистые функции без сети и браузера.
export const PC_DEFAULT = 'http://127.0.0.1:3100';

// Адрес сервера ПК-версии. По умолчанию локальный; можно задать в localStorage (ключ pc_url).
export function pcBase(store) {
  let v = '';
  try { v = String((store && store.getItem('pc_url')) || ''); } catch { v = ''; }
  v = v.trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s/]+$/.test(v) ? v : PC_DEFAULT;
}

// Данные для окна подтверждения из ответа /api/update/check.
export function describeUpdate(c) {
  const x = c || {};
  const lines = [...(x.changes || []), ...(x.webChanges || [])];
  const ver = x.next && x.version && x.next !== x.version ? `${x.version} → ${x.next}` : (x.version || '');
  return {
    title: x.important ? 'Важное обновление ПК-версии' : 'Доступно обновление ПК-версии',
    version: ver, lines, extra: (x.more || 0) + (x.webMore || 0),
    important: !!x.important, needsRestart: !!(x.behind > 0 || x.coreNew),
  };
}

// Короткий итог после установки (ответ /api/update/apply).
export function applySummary(r) {
  const x = r || {};
  const parts = [];
  if (x.restarting) parts.push('ПК-версия обновлена и перезапускается.');
  else if (x.codeUpdated || x.coreUpdated) parts.push('ПК-версия обновлена. Перезапустите приложение на ПК.');
  else parts.push('ПК-версия: изменений кода не было.');
  if (x.webUpdated) parts.push('Файлы веб-версии на ПК обновлены.');
  if (x.webNote) parts.push(x.webNote);
  return parts.join(' ');
}
