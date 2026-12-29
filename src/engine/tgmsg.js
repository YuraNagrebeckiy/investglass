// Сообщения в Telegram об автоторговле: чистые функции без сети и браузера. Токен бота и номер чата вводит пользователь; сообщение уходит напрямую в Telegram Bot API.
import { platformLabel } from '../platform.js';
export const TG_DEFAULTS = { on: false, token: '', chat: '', entries: true, exits: true, service: false, cloud: false };

// Вид уведомления по заголовку всплывающего окна автоторговли (autopanel.js): вход, выход или служебное.
export function kindOf(title) {
  const t = String(title || '').trim();
  if (/^Автоторговля: вход/.test(t)) return 'entry';
  if (/^Автоторговля: выход/.test(t)) return 'exit';
  if (/^Автоторговля/.test(t)) return 'service';
  return null;
}
export const validToken = (t) => /^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(String(t || '').trim());
export const validChat = (c) => /^-?\d{3,}$/.test(String(c || '').trim()) || /^@[A-Za-z][A-Za-z0-9_]{4,}$/.test(String(c || '').trim());
export function wanted(kind, c) {
  if (!kind || !c || !c.on || !validToken(c.token) || !validChat(c.chat)) return false;
  return (kind === 'entry' && !!c.entries) || (kind === 'exit' && !!c.exits) || (kind === 'service' && !!c.service);
}
// Запасной текст, когда карточку сделки собрать не удалось: к заголовку добавляется метка платформы (PC или Web), если она задана.
export function format(kind, title, text, at = Date.now()) {
  const body = String(text || ''), icon = kind === 'entry' ? '🟢' : kind === 'exit' ? (/тейк/.test(body) ? '✅' : /стоп/.test(body) ? '🛑' : '🔔') : 'ℹ️', plat = platformLabel();
  const when = new Date(at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `${icon} ${String(title || '').trim()}${plat ? ' · ' + plat : ''}\n${body}\n${kind === 'entry' || kind === 'exit' ? 'Виртуальная сделка, деньги не настоящие.\n' : ''}${when}`;
}
// Одинаковое сообщение не уходит дважды за ttl мс. sent: Map, меняется на месте.
export function fresh(sent, key, now = Date.now(), ttl = 60e3) {
  for (const [k, t] of sent) if (now - t > ttl) sent.delete(k);
  if (sent.has(key)) return false;
  sent.set(key, now);
  return true;
}
// Номер чата из ответа getUpdates: берётся последнее сообщение.
export function parseChat(j) {
  const list = j && j.ok && Array.isArray(j.result) ? j.result : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const u = list[i], m = u.message || u.edited_message || u.channel_post || (u.my_chat_member && u.my_chat_member) || null, ch = m && m.chat;
    if (ch && ch.id != null) return { id: String(ch.id), title: ch.title || [ch.first_name, ch.last_name].filter(Boolean).join(' ') || ch.username || '' };
  }
  return null;
}
export function explain(j, status) {
  if (j && j.ok) return '';
  const d = (j && j.description) || '';
  if (status === 401 || /Unauthorized/i.test(d)) return 'токен не принят (проверьте токен из BotFather)';
  if (/chat not found/i.test(d)) return 'чат не найден: сначала напишите боту любое сообщение или /start';
  if (/bot was blocked|Forbidden/i.test(d)) return 'бот заблокирован или не имеет доступа к чату';
  if (status === 429) return 'Telegram просит подождать (слишком много сообщений)';
  return d || 'ошибка Telegram' + (status ? ' (' + status + ')' : '');
}
