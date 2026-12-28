// Секреты (токен Telegram, ключ OpenRouter) живут только на устройстве и в облако не уходят.
export const SECRET_KEYS = ['ig_na_key', 'ig_tg'];
export const isSecretKey = (k) => SECRET_KEYS.includes(String(k));
export const isSyncable = (k) => /^ig_/.test(String(k)) && !isSecretKey(k);

// Переносит прежние облачные значения в локальные ключи na_key и tg_cfg. Повторный запуск ничего не меняет.
// Для Telegram прежний приоритет сохраняется: значения ig_tg перекрывали tg_cfg.
export function migrateSecrets(st) {
  const moved = [], skipped = [];
  const get = (k) => { try { return st.getItem(k); } catch { return null; } };
  try {
    const key = get('ig_na_key');
    if (key !== null) {
      if (key && !get('na_key')) st.setItem('na_key', key);
      st.removeItem('ig_na_key'); moved.push('ig_na_key');
    }
    const tg = get('ig_tg');
    if (tg !== null) {
      let a = null; try { a = JSON.parse(tg); } catch { a = null; }
      if (a && typeof a === 'object' && !Array.isArray(a)) {
        let b = {}; try { b = JSON.parse(get('tg_cfg')) || {}; } catch { b = {}; }
        st.setItem('tg_cfg', JSON.stringify({ ...b, ...a, cloud: false }));
        st.removeItem('ig_tg'); moved.push('ig_tg');
      } else skipped.push('ig_tg');
    }
  } catch { /* хранилище недоступно: ничего не меняем */ }
  return { moved, skipped };
}
