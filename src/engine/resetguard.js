// Защита от сброса данных при смене метки epoch в config/sheets.json: без резервной копии и подтверждения ничего не удаляется.
// st: { keys(): string[], get(k), set(k, v), rm(k) }.
export const RESET_RE = /^(ig_|u:|auth_|cloud)/;
export const EPOCH_KEY = 'cloud_epoch', SKIP_KEY = 'cloud_epoch_skip';
export const wipeKeys = (keys) => keys.filter((k) => RESET_RE.test(k) && k !== EPOCH_KEY && k !== SKIP_KEY);

export function makeBackup(st, now = Date.now()) {
  const items = {};
  for (const k of wipeKeys(st.keys())) { const v = st.get(k); if (v !== null && v !== undefined) items[k] = v; }
  return { format: 'investglass-backup', version: 1, createdAt: new Date(now).toISOString(), count: Object.keys(items).length, items };
}
export const backupName = (now = Date.now()) => 'investglass-backup-' + new Date(now).toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.json';

// none: ничего не делать; stamp: удалять нечего, метка записана тихо; ask: на устройстве есть данные, нужен запрос.
export function resetPlan(st, epoch) {
  if (!epoch || st.get(EPOCH_KEY) === epoch || st.get(SKIP_KEY) === epoch) return { action: 'none', count: 0 };
  const count = wipeKeys(st.keys()).length;
  if (!count) { st.set(EPOCH_KEY, epoch); return { action: 'stamp', count: 0 }; }
  return { action: 'ask', count };
}
export function performReset(st, epoch, ok) {
  if (!ok || !ok.downloaded || !ok.confirmed) return { done: false, reason: 'no_confirmation' };
  const keys = wipeKeys(st.keys());
  for (const k of keys) st.rm(k);
  st.set(EPOCH_KEY, epoch); st.rm(SKIP_KEY);
  return { done: true, removed: keys.length };
}
export const declineReset = (st, epoch) => { st.set(SKIP_KEY, epoch); };
