// Кнопка «Купить» вместо «Записать вход в журнал»: проверка денег на счёте перед покупкой.
// Крипта покупается на счёте брокера по крипте (в долларах, USDT равен USD), всё с Мосбиржи на счёте брокера Мосбиржи (в рублях).
// Не хватает денег: покупка блокируется и показывается, сколько нужно и где взять.
import { store } from './ledgerstore.js';
import { accountFor, cashCur } from './engine/tradeops.js';

const $ = (id) => document.getElementById(id);
const nf = (x, d = 2) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x);

function rename() {
  const b = $('shEnter');
  if (b && /Записать.*журнал/i.test(b.textContent)) b.textContent = 'Купить';
  else if (b && /Записано в журнал/i.test(b.textContent)) b.textContent = 'Куплено';
  const g = $('enGo'); if (g && /Записать в журнал/i.test(g.textContent)) g.textContent = 'Купить';
  const h = document.querySelector('#enMod h2'); if (h && h.textContent === 'Параметры сделки') h.textContent = 'Покупка';
}

function setup(m) {
  if (m.dataset.buy) return;
  m.dataset.buy = '1';
  const crypto = !!m.querySelector('#enEx'), market = crypto ? 'crypto' : 'stocks', cur = cashCur(market), label = cur === 'USD' ? 'USD (USDT)' : '₽';
  const eq = m.querySelector('#enEq'), calc = m.querySelector('#enCalc');
  const acc = () => { const brk = m.querySelector('#enBrk'); return accountFor(store.read(), { market, broker: brk && brk.value }); };
  const st = store.read();
  if (crypto) {
    const a = accountFor(st, { market }), sel = m.querySelector('#enEx');
    if (a && sel) { [...sel.options].forEach((o) => { if (o.value !== a.brokerId) o.remove(); }); if (sel.options.length) sel.value = a.brokerId; }
  } else {
    const sel = m.querySelector('#enBrk'), ids = st.brokers.filter((b) => b.kind !== 'crypto').map((b) => b.brokerId);
    if (sel && ids.length) [...sel.options].forEach((o) => { if (!ids.includes(o.value)) o.remove(); });
  }
  const info = document.createElement('div');
  info.id = 'buyFunds'; info.className = 'note';
  if (calc) calc.after(info);
  const fill = () => {
    const a = acc(); if (!a || !eq) return;
    eq.value = String(Math.floor((a.cash[cur] || 0) * 100) / 100);
    eq.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const upd = () => {
    const a = acc(), pl = m._plan, fee = m._fee || 0;
    let text = '', bad = false;
    if (!a) {
      text = crypto ? 'Брокер по крипте не добавлен. Откройте «Кабинет» и добавьте брокера по крипте, заведите на его счёт рубли и купите USD в разделе «Валюты».' : 'Брокер Мосбиржи не добавлен. Откройте «Кабинет», добавьте брокера и заведите на его счёт рубли.';
      bad = true;
    } else {
      const have = a.cash[cur] || 0;
      text = `Счёт «${a.name}»: доступно ${nf(have)} ${label}.`;
      if (pl) {
        const need = (pl.margin + fee * pl.notional) * 1.001;
        text += ` Нужно ${nf(need)} ${label}: маржа ${nf(pl.margin)} и комиссия ${nf(fee * pl.notional)}.`;
        if (need > have + 1e-9) { bad = true; text += ` Не хватает ${nf(need - have)} ${label}. ` + (crypto ? 'Купите USD в разделе «Валюты» на счёт этого брокера или заведите рубли в «Кабинете».' : 'Заведите рубли на счёт брокера в «Кабинете».'); }
      } else if (have <= 0) { bad = true; text += ' На счёте нет денег.'; }
    }
    info.textContent = text; info.style.color = bad ? 'var(--bad,#A94841)' : '';
    m.dataset.bad = bad ? '1' : '';
  };
  m._buyUpd = upd;
  const brk = m.querySelector('#enBrk'); if (brk) brk.addEventListener('change', () => { fill(); upd(); });
  m.addEventListener('input', upd); m.addEventListener('change', upd);
  fill(); upd();
}

function scan() {
  rename();
  const m = $('enMod'); if (m && store) setup(m);
}

if (typeof document !== 'undefined') {
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true, characterData: true });
  scan();
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || t.id !== 'enGo') return;
    const m = $('enMod'); if (!m || !m._buyUpd) return;
    m._buyUpd();
    if (m.dataset.bad === '1') { e.stopImmediatePropagation(); e.preventDefault(); return; }
    setTimeout(() => window.dispatchEvent(new Event('ig-journal')), 1000);
  }, true);
}
