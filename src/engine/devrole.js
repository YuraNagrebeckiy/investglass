// Роль устройства при облачной синхронизации (sheetsync.js). Основное устройство торгует и шлёт в Telegram: данные из облака ему не перезагружают страницу, иначе длинный просмотр и проход автоторговли обрываются.
// Устройство только для просмотра (например, телефон) получает данные, но ничего не отправляет в облако и не шлёт сообщения в Telegram. Роль хранится только на устройстве (ключ dev_role) и в облако не уходит.
// Служебные ключи устройства не синхронизируются: они меняются каждую минуту и важны только этому устройству (флаг работы автоторговли, её пульс и снимок настроек, журнал перезапусков, список совпадений просмотра).
export const LOCAL_KEYS = ['ig_og_hits', 'ig_autotrade_run', 'ig_autotrade_alive', 'ig_autotrade_cfg_run', 'ig_life', 'ig_life_last', 'ig_starts'];
export const ROLES = ['', 'primary', 'viewer'];
export const roleOf = (x) => (ROLES.includes(x) ? x : '');
export const isPrimary = (role, trading) => role === 'primary' || !!trading;
export const mayPush = (role) => role !== 'viewer';
export const blocksTelegram = (role) => role === 'viewer';
