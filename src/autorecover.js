// Браузерная часть восстановления автоторговли (логика и тесты: engine/autorecover.js). Грузится перед autopanel.js (см. boot.js).
// 1) Синхронно, до загрузки панели: если торговля была включена, а у какого-то счёта нет резерва в кабинете, этот счёт выключается в настройках, остальные продолжаются.
// 2) Асинхронно: если резерв в кабинете есть, а счёта автоторговли в базе браузера нет (и открытых позиций тоже нет), счёт создаётся заново на сумму резерва.
// Деньги не двигаются: возврат в кабинет делает обычное выключение автоторговли или кнопка «Закрыть позиции и вернуть деньги», один раз и на сумму счёта.
import { createStore, idbBackend } from './store/simstore.js';
import { store as cab } from './ledgerstore.js';
import { frozenOf } from './engine/cabinetlink.js';
import { mirroredIn } from './engine/automirror.js';
import './automirrorrun.js'; // проводка сделок автоторговли в кабинет (отключается вместе с этим модулем: ?off=autorecover)
import { loadCfg, saveCfg } from './engine/autocfg.js';
import { RUNKEY, SNAPKEY, normalizeCfg, recoverAccounts } from './engine/autorecover.js';

const CLS = ['crypto', 'moex'];
const reserveOf = (c) => { try { return frozenOf(cab.read(), c); } catch { return null; } };
const mirroredOf = (c) => { try { return mirroredIn(cab.read(), c); } catch { return []; } };
const stores = {};
const getStore = (c) => (stores[c] ||= createStore(idbBackend('investglass-sim-' + c)));
const note = (v) => { try { localStorage.setItem('ig_recover_last', JSON.stringify({ at: Date.now(), ...v })); } catch { /* нет места */ } };

function fixCfg() {
  try {
    if (localStorage.getItem(RUNKEY) !== '1') return [];
    const reserves = Object.fromEntries(CLS.map((c) => [c, reserveOf(c)]));
    const { cfg, dropped } = normalizeCfg(loadCfg(localStorage), reserves);
    if (!dropped.length) return [];
    saveCfg(localStorage, cfg);
    const raw = localStorage.getItem(SNAPKEY);
    if (raw) localStorage.setItem(SNAPKEY, JSON.stringify(normalizeCfg(loadCfg({ getItem: () => raw }), reserves).cfg));
    return dropped;
  } catch { return []; }
}

if (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && cab) {
  const dropped = fixCfg();
  recoverAccounts({ reserveOf, getStore, mirroredOf, log: async (c, kind, text) => getStore(c).logDecision({ key: 'settings', kind, at: Date.now(), text }) })
    .then(async (res) => {
      for (const c of dropped) { try { await getStore(c).logDecision({ key: 'settings', kind: 'run:off', at: Date.now(), text: 'Счёт выключен при продолжении после перезагрузки: резерв в кабинете не найден.' }); } catch { /* журнал недоступен */ } }
      note({ res, dropped });
      if (res.some((r) => r.action === 'restore')) window.dispatchEvent(new Event('ig-ledger'));
    })
    .catch((e) => note({ error: e.message }));
}
