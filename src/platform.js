// Метка платформы в сообщениях Telegram и в анализе: PC (ПК-версия) или Web (сайт).
// Если оболочка заранее задала window.IG_PLATFORM, она сохраняется. Иначе страница сама проверяет, отвечает ли на этом
// компьютере сервер InvestGlass PC (GET /api/health, name = investglass-pc): отвечает, значит PC, нет, значит Web.
// Проверка повторяется раз в 5 минут. Вне браузера (тесты, Node) метка не задана, тексты сообщений остаются прежними.
export const PLATFORMS = ['PC', 'Web'];
export const platformLabel = () => (PLATFORMS.includes(globalThis.IG_PLATFORM) ? globalThis.IG_PLATFORM : '');

export const PC_DEFAULT_URL = 'http://127.0.0.1:3100';

export function pcUrl(storage) {
  let u = '';
  try { u = (storage && storage.getItem('pc_url')) || ''; } catch { u = ''; }
  return String(u || PC_DEFAULT_URL).replace(/\/+$/, '');
}

export async function detectPlatform({ fetchFn = globalThis.fetch, storage = globalThis.localStorage, timeoutMs = 1500 } = {}) {
  if (typeof fetchFn !== 'function') return 'Web';
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    const r = await fetchFn(pcUrl(storage) + '/api/health', { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
    const j = await r.json();
    return j && j.ok === true && j.name === 'investglass-pc' ? 'PC' : 'Web';
  } catch { return 'Web'; } finally { if (timer) clearTimeout(timer); }
}

if (typeof window !== 'undefined') {
  const preset = PLATFORMS.includes(window.IG_PLATFORM);
  if (!preset) {
    window.IG_PLATFORM = 'Web';
    const check = () => detectPlatform().then((p) => { window.IG_PLATFORM = p; });
    check();
    setInterval(check, 5 * 60 * 1000);
  }
}
