// Метка платформы в сообщениях Telegram и в анализе: PC (ПК-версия) или Web (сайт).
// ПК-оболочка до загрузки модулей ставит window.IG_PLATFORM = 'PC'. Если в браузере метка не задана, модуль сам ставит 'Web'.
// Вне браузера (тесты, Node) метка не задана, поэтому тексты сообщений остаются прежними.
export const PLATFORMS = ['PC', 'Web'];
export const platformLabel = () => (PLATFORMS.includes(globalThis.IG_PLATFORM) ? globalThis.IG_PLATFORM : '');
if (typeof window !== 'undefined' && !window.IG_PLATFORM) window.IG_PLATFORM = 'Web';
