// Сопровождение открытых позиций автоторговли после нажатия «Стоп»: «Стоп» только прекращает новые входы.
// Позиции продолжают отслеживаться по свечам и закрываются по стопу или тейку (тот же движок и те же правила, что в autopanel.js, но без анализа и без новых входов).
// Когда закрыта последняя позиция, резерв возвращается в кабинет с итогом, как при обычном выключении. Закрытие вручную остаётся только по кнопке «Закрыть позиции и вернуть деньги в кабинет» (и из кабинета).
// Окно выключения в autopanel.js спрашивает «закрыть всё или только остановить входы»: здесь на этот вопрос всегда даётся ответ «только остановить входы», чтобы случайное «ОК» не закрыло позиции.
// Работает, пока страница открыта (видимая или фоновая вкладка). Пока автоторговля включена (ig_autotrade_run = 1), модуль ничего не делает: позиции ведёт сама автоторговля.
import * as okx from './data/okx.js';
import * as moex from './data/moex.js';
import { createStore, idbBackend } from './store/simstore.js';
import { runCycle } from './engine/autoloop.js';
import { closedOnly } from './engine/analyzer.js';
import { store as cab } from './ledgerstore.js';
import { frozenOf, thawFunds, mirroredOpen } from './engine/cabinetlink.js';
import { TITLE, CURRENCY } from './engine/autocfg.js';
import { notify } from './alerts.js';

const CLS = ['crypto', 'moex'], RUNKEY = 'ig_autotrade_run', EVERY = 5 * 60e3;
const NO_MOEX = new Set(['5m', '15m', '30m', '4h']), NO_OKX = new Set(['10m']);
const REASON = { stop: 'стоп', tp: 'тейк', stop_gap: 'стоп с гэпом', tp_gap: 'тейк с гэпом', time: 'по времени', manual_close: 'закрыто вручную', liquidation: 'ликвидация', liquidation_gap: 'ликвидация с гэпом' };
const KEEP_TEXT = 'Новые входы остановлены. Открытые позиции остались и продолжают отслеживаться по стопу и тейку, пока страница открыта; деньги вернутся в кабинет после закрытия последней.';
const stores = {};
const store = (c) => (stores[c] ||= createStore(idbBackend('investglass-sim-' + c)));
const nf = (x) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(x);
const log = async (c, kind, text) => { try { await store(c).logDecision({ key: 'settings', kind, at: Date.now(), text }); } catch { /* журнал недоступен */ } };
const openOf = async (c) => (await store(c).listPositions()).filter((p) => !p.archived && p.status !== 'closed');
let busy = false, told = false;

function loadCandles(c, tf) {
  if (c.market === 'crypto') return NO_OKX.has(tf) ? Promise.reject(new Error('tf')) : okx.candles(c.id, tf, 300);
  if (NO_MOEX.has(tf)) return Promise.reject(new Error('tf'));
  if (c.market === 'fx') return moex.fx(c.id.replace('RUB', ''), tf).then((r) => r.candles);
  return moex.candles(c.id, tf);
}

async function tick() {
  if (busy || !cab) return;
  if (localStorage.getItem(RUNKEY) === '1') return;
  busy = true;
  try {
    const accounts = {};
    let openTotal = 0;
    for (const cls of CLS) {
      try {
        if (!frozenOf(cab.read(), cls)) continue;
        const s = store(cls);
        if (!(await s.getAccount())) continue;
        const n = (await openOf(cls)).length;
        if (n) { accounts[cls] = { store: s, enabled: true, cfg: {} }; openTotal += n; }
      } catch { /* хранилище недоступно: повторим в следующий раз */ }
    }
    if (openTotal) {
      if (!told) { told = true; notify('Автоторговля: сопровождение сделок', `Открытых позиций ${openTotal}. ` + KEEP_TEXT, 'deal'); }
      const out = await runCycle({ now: Date.now(), accounts, candidates: [], analyze: async () => { throw new Error('анализ не нужен'); }, priceOf: async () => NaN, loadTrack: async (p) => closedOnly(await loadCandles({ market: p.market, id: p.symbol }, p.tf), p.tf, Date.now()).candles, lotOf: () => 0, memo: new Map() });
      for (const e of out.events) if (REASON[e.type]) notify('Автоторговля: выход', `${e.id.split(':')[1] || e.id}: ${REASON[e.type]}`, e.type.startsWith('tp') ? 'deal' : 'reversal');
    }
    for (const cls of CLS) {
      try {
        if (!frozenOf(cab.read(), cls)) continue;
        const s = store(cls), acc = await s.getAccount();
        if (!acc || (await openOf(cls)).length || mirroredOpen(cab.read(), cls).length) continue;
        const t = thawFunds(cab, cls, acc.cash);
        if (t.ok) {
          const text = `${TITLE[cls]}: в кабинет возвращено ${nf(acc.cash)} ${CURRENCY[cls]} (итог ${acc.cash - acc.budget >= 0 ? '+' : '−'}${nf(Math.abs(acc.cash - acc.budget))})`;
          await log(cls, 'run:off', 'Последняя позиция закрыта, деньги возвращены: ' + text);
          notify('Автоторговля: деньги возвращены', text, 'deal');
          told = false;
        }
      } catch { /* повторим в следующий раз */ }
    }
  } catch { /* связь или хранилище недоступны: повторим в следующий раз */ } finally { busy = false; }
}

if (typeof window !== 'undefined' && typeof localStorage !== 'undefined' && cab) {
  const nativeConfirm = window.confirm.bind(window);
  window.confirm = (msg) => (/^Открытых виртуальных позиций: \d+\.[\s\S]*закрыть их все по текущей цене/.test(String(msg)) ? false : nativeConfirm(msg));
  const fix = (el) => { const t = el && el.lastChild; if (t && /не отслеживаются до следующего включения/.test(t.textContent || '')) t.textContent = KEEP_TEXT; };
  const watch = () => { const box = document.getElementById('toasts'); if (!box) return false; new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.nodeType === 1) fix(n); }).observe(box, { childList: true }); return true; };
  if (!watch()) { const w = new MutationObserver(() => { if (watch()) w.disconnect(); }); w.observe(document.body, { childList: true }); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  setInterval(tick, EVERY);
  setTimeout(tick, 20000);
}
