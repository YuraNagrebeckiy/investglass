// Метка платформы в сообщениях Telegram и в анализе: PC (ПК-версия) или Web (сайт).
// Если оболочка заранее задала window.IG_PLATFORM, она сохраняется. Иначе страница сама проверяет, отвечает ли на этом
// компьютере сервер InvestGlass PC (GET /api/health, name = investglass-pc): отвечает, значит PC, нет, значит Web.
// Проверка повторяется раз в 5 минут. Вне браузера (тесты, Node) метка не задана, тексты сообщений остаются прежними.
// Страховка для любых отправителей в Telegram (сделки, идеи, уровни, новости по облигациям, служебные и тестовые сообщения): если в первых двух строках
// текста (для фото в подписи) метки PC или Web нет, она добавляется к первой строке через « · ». Так не остаётся неподписанных сообщений,
// даже если отправитель забыл про метку. Пока первая проверка не закончилась (до 1,5 с после загрузки), отправка в Telegram ждёт её результата.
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

const HAS_LABEL = /(^|[\s·\-])(PC|Web)(?=$|[\s·\-,.:;)])/;
// Добавляет метку к первой строке, если её нет в первых двух строках. Пустая метка или пустой текст ничего не меняют.
export function tagText(text, plat) {
  const s = String(text ?? '');
  if (!plat || !s.trim()) return s;
  if (HAS_LABEL.test(s.split('\n').slice(0, 2).join('\n'))) return s;
  const i = s.indexOf('\n');
  return i < 0 ? `${s} · ${plat}` : `${s.slice(0, i)} · ${plat}${s.slice(i)}`;
}
const TG_URL = /^https:\/\/api\.telegram\.org\/bot[^/]+\/(sendMessage|sendPhoto)$/;
// Параметры запроса к Telegram с проставленной меткой: sendMessage (поле text) и sendPhoto (подпись caption). Чужие адреса и тела не трогаются.
export function tagTelegramRequest(url, init, plat) {
  const m = TG_URL.exec(String(url || ''));
  if (!m || !plat || !init || !init.body) return init;
  const key = m[1] === 'sendPhoto' ? 'caption' : 'text', b = init.body;
  try {
    if (typeof URLSearchParams !== 'undefined' && b instanceof URLSearchParams) {
      if (!b.has(key)) return init;
      const n = new URLSearchParams(b); n.set(key, tagText(n.get(key), plat));
      return { ...init, body: n };
    }
    if (typeof FormData !== 'undefined' && b instanceof FormData) {
      if (!b.has(key)) return init;
      const n = new FormData();
      for (const [k, v] of b.entries()) n.append(k, k === key && typeof v === 'string' ? tagText(v, plat) : v);
      return { ...init, body: n };
    }
  } catch { /* тело не разобрать: уходит как есть */ }
  return init;
}

if (typeof window !== 'undefined') {
  const preset = PLATFORMS.includes(window.IG_PLATFORM);
  let ready = Promise.resolve();
  if (!preset) {
    window.IG_PLATFORM = 'Web';
    const check = () => detectPlatform().then((p) => { window.IG_PLATFORM = p; });
    ready = check();
    setInterval(check, 5 * 60 * 1000);
  }
  if (window.fetch && !window.__igTgLabel) {
    window.__igTgLabel = true;
    const f0 = window.fetch.bind(window);
    window.fetch = async (u, o) => {
      const url = typeof u === 'string' ? u : '';
      if (!TG_URL.test(url)) return f0(u, o);
      await ready;
      return f0(u, tagTelegramRequest(url, o, platformLabel()));
    };
  }
}
