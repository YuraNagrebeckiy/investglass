// Проводка сделок автоторговли в «Кабинет» (логика и тесты: engine/automirror.js). Грузится вместе с autorecover.js, до autopanel.js (см. boot.js).
// Раз в 15 секунд (видимая или фоновая вкладка): открытые позиции автоторговли проводятся в кабинете из резерва, закрытые возвращают маржу с результатом.
// Если при выключении кабинет отказал в возврате резерва («ig-mirror-thaw»: закрытия ещё не проведены), модуль проводит закрытия и повторяет возврат сам, один раз.
// Перед проводкой база сверяется с кабинетом: позиции, которые уже закрыты там (другим устройством или вручную), закрываются здесь теми же данными (engine/adopt.js).
// Стратегия, сигналы и панель не затрагиваются: модуль только читает базу автоторговли и пишет в кабинет.
import { createStore, idbBackend } from './store/simstore.js';
import { store as cab } from './ledgerstore.js';
import { frozenOf, thawFunds, mirroredOpen } from './engine/cabinetlink.js';
import { syncMirror } from './engine/automirror.js';
import { adoptCabinetCloses } from './engine/adopt.js';
import { TITLE, CURRENCY } from './engine/autocfg.js';
import { notify } from './alerts.js';

const CLS = ['crypto', 'moex'], RUNKEY = 'ig_autotrade_run', EVERY = 15000;
const stores = {}, want = new Set(), warned = new Set();
const store = (c) => (stores[c] ||= createStore(idbBackend('investglass-sim-' + c)));
const nf = (x) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(x);
const log = async (c, kind, text) => { try { await store(c).logDecision({ key: 'settings', kind, at: Date.now(), text }); } catch { /* журнал недоступен */ } };
let busy = false, again = false;

async function sync() {
  if (!cab) return;
  if (busy) { again = true; return; }
  busy = true;
  try {
    for (const cls of CLS) {
      try {
        if (!frozenOf(cab.read(), cls)) { want.delete(cls); continue; }
        const s = store(cls);
        if (!(await s.getAccount())) continue;
        try { await adoptCabinetCloses(s, cab.read()); } catch { /* сверка повторится в следующий раз */ }
        const r = await syncMirror(s, cab, cls);
        for (const f of r.failed) if (!warned.has(f.id)) { warned.add(f.id); await log(cls, 'cfg', `Сделка ${f.id} не проведена в кабинете: ${f.text}`); }
        if (want.has(cls) && localStorage.getItem(RUNKEY) !== '1') {
          const open = (await s.listPositions()).filter((p) => !p.archived && p.status !== 'closed');
          if (!open.length && !mirroredOpen(cab.read(), cls).length) {
            const acc = await s.getAccount(), t = thawFunds(cab, cls, acc.cash);
            if (t.ok) {
              want.delete(cls);
              const text = `${TITLE[cls]}: в кабинет возвращено ${nf(acc.cash)} ${CURRENCY[cls]} (итог ${acc.cash - acc.budget >= 0 ? '+' : '−'}${nf(Math.abs(acc.cash - acc.budget))})`;
              await log(cls, 'run:off', 'Деньги возвращены после проведения сделок: ' + text);
              notify('Автоторговля: деньги возвращены', text, 'deal');
            }
          }
        }
      } catch { /* хранилище недоступно: повторим в следующий раз */ }
    }
  } finally { busy = false; if (again) { again = false; setTimeout(sync, 500); } }
}

if (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && cab) {
  window.addEventListener('ig-mirror-thaw', (e) => { if (e.detail && e.detail.cls) want.add(e.detail.cls); sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setInterval(sync, EVERY);
  setTimeout(sync, 6000);
}
