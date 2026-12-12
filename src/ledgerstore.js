// Общее хранилище кабинета: любой раздел приложения (Валюты, Облигации, Анализ, Журнал) проводит операции через него.
// Состояние каждый раз читается из localStorage заново, поэтому разделы не затирают операции друг друга.
import { loadState, saveState, commit, migrate } from './engine/core.js';
import { newState } from './engine/ledger.js';

const uid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));

export function createStore({ storage, emit = () => {} } = {}) {
  const read = () => loadState(storage, newState).state;
  // fn получает свежее состояние и возвращает результат операции ({ state } или { error }).
  function run(fn, meta = {}) {
    const res = fn(read());
    const c = commit(read(), res, { opId: meta.opId || uid(), now: meta.now });
    if (c.error) return c;
    if (meta.extra && c.op) Object.assign(c.op, meta.extra);
    const w = saveState(storage, c.state);
    if (!w.ok) return { error: w.error };
    emit();
    return c;
  }
  function reset(extraKeys = []) {
    const w = saveState(storage, migrate(newState()));
    for (const k of extraKeys) storage.removeItem(k);
    emit();
    return w;
  }
  const cash = (b, cur) => (b && b.cash && b.cash[cur]) || 0;
  return { read, run, reset, cash, emit };
}

const browser = typeof window !== 'undefined' && typeof localStorage !== 'undefined';
export const store = browser ? createStore({ storage: localStorage, emit: () => window.dispatchEvent(new Event('ig-ledger')) }) : null;
