// Хранилище виртуальной торговли: счёт, позиции, журнал решений. Интерфейс backend один, поэтому логика проверяется на памяти, а в браузере работает на IndexedDB.
// IndexedDB выбран вместо localStorage: объём журнала решений и снимков быстро превысит лимит около 5 МБ.
// Все изменения счёта и позиции записываются одной транзакцией (batch): после сбоя не бывает позиции без списания денег.
// Резервная копия: exportAll() отдаёт JSON, importAll() принимает его; выгрузка в Google Таблицу строится поверх этих функций отдельным шагом.
import { advance, settle, newAccount, SIM_VERSION } from '../engine/simulator.js';

export const STORES = ['accounts', 'positions', 'decisions', 'meta'];
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

export function memoryBackend() {
  const m = Object.fromEntries(STORES.map((s) => [s, new Map()]));
  return {
    async get(s, k) { return clone(m[s].get(k)); },
    async all(s) { return [...m[s].values()].map(clone); },
    async batch(ops) {
      for (const o of ops) if (!m[o.store]) throw new Error('нет хранилища ' + o.store);
      for (const o of ops) { if (o.op === 'del') m[o.store].delete(o.key); else m[o.store].set(o.value.id, clone(o.value)); }
    },
  };
}

// IndexedDB. Записи имеют поле id. Одна транзакция на batch.
export function idbBackend(name = 'investglass-sim') {
  let dbp = null;
  const open = () => (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = async (stores, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => { const tx = db.transaction(stores, mode); let out; tx.oncomplete = () => res(out); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); out = fn(tx); });
  };
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return {
    async get(s, k) { const db = await open(); return req(db.transaction(s).objectStore(s).get(k)); },
    async all(s) { const db = await open(); return req(db.transaction(s).objectStore(s).getAll()); },
    async batch(ops) { const names = [...new Set(ops.map((o) => o.store))]; await run(names, 'readwrite', (tx) => { for (const o of ops) { const st = tx.objectStore(o.store); if (o.op === 'del') st.delete(o.key); else st.put(o.value); } }); },
  };
}

export function createStore(backend) {
  const put = (store, value) => ({ op: 'put', store, value });
  const api = {
    backend,
    getAccount: (id = 'main') => backend.get('accounts', id),
    async initAccount(budget, opt = {}) { const a = await backend.get('accounts', opt.id || 'main'); if (a) return a; const acc = newAccount(budget, opt); await backend.batch([put('accounts', acc)]); return acc; },
    listPositions: async (status) => (await backend.all('positions')).filter((p) => !status || p.status === status).sort((a, b) => a.fillT - b.fillT),
    listDecisions: async (limit = 200) => (await backend.all('decisions')).sort((a, b) => b.at - a.at).slice(0, limit),
    // Журнал решений: открыто, отказ, пропуск. Идентификатор детерминированный, повторная запись того же решения не плодит дубли.
    decisionRec: (rec) => ({ ...rec, id: `${rec.key}:${rec.kind}:${rec.at}`, version: SIM_VERSION }),
    async logDecision(rec) { const r = api.decisionRec(rec); await backend.batch([put('decisions', r)]); return r; },
    async commitOpen({ account, position, decision }) { await backend.batch([put('accounts', account), put('positions', position), put('decisions', api.decisionRec({ ...decision, kind: 'open', at: position.openedAt * 1000 }))]); },
    async commitClose({ account, position }) { await backend.batch([put('accounts', account), put('positions', position), put('decisions', api.decisionRec({ key: position.id, kind: 'close:' + position.exitReason, at: position.exitT * 1000, net: position.net, exit: position.exit }))]); },
    // Один проход: каждая открытая позиция прокручивается по новым свечам. Пауза (закрытая вкладка, сон) учитывается: свечи за это время обрабатываются по порядку.
    async tick(loadCandles, { now = Date.now() } = {}) {
      const meta = await backend.get('meta', 'lastTick'), pausedSec = meta ? Math.round((now - meta.at) / 1000) : null, events = [];
      let account = await api.getAccount();
      if (!account) return { events, pausedSec, account: null };
      for (const p of await api.listPositions('open')) {
        const cs = await loadCandles(p);
        if (!Array.isArray(cs) || !cs.length) { events.push({ id: p.id, type: 'no_data' }); continue; }
        const r = advance(p, cs);
        if (r.closed) { account = settle(account, r.position); await api.commitClose({ account, position: r.position }); }
        else if (r.position !== p && (r.position.status !== p.status || r.position.lastT !== p.lastT || r.position.bars !== p.bars)) await backend.batch([put('positions', r.position)]);
        events.push(...r.events.map((e) => ({ id: p.id, ...e })));
      }
      await backend.batch([put('meta', { id: 'lastTick', at: now })]);
      return { events, pausedSec, account };
    },
    async exportAll() { return { version: SIM_VERSION, exportedAt: Date.now(), accounts: await backend.all('accounts'), positions: await backend.all('positions'), decisions: await backend.all('decisions') }; },
    async importAll(json) {
      if (!json || json.version !== SIM_VERSION || !Array.isArray(json.accounts) || !Array.isArray(json.positions) || !Array.isArray(json.decisions)) throw new Error('Файл резервной копии не распознан');
      const ok = (r) => r && typeof r.id === 'string';
      const bad = [...json.accounts, ...json.positions, ...json.decisions].find((r) => !ok(r));
      if (bad) throw new Error('В резервной копии есть запись без идентификатора');
      await backend.batch([...json.accounts.map((r) => put('accounts', r)), ...json.positions.map((r) => put('positions', r)), ...json.decisions.map((r) => put('decisions', r))]);
      return { accounts: json.accounts.length, positions: json.positions.length, decisions: json.decisions.length };
    },
  };
  return api;
}
