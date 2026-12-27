import './hints.js';
import { TOP_SIZES } from './engine/cryptosearch.js';
// Выбор размера списка крипты (50, 100, 300 или 600 монет по обороту) в окне «Общего анализа». Значение хранится на устройстве (ig_crypto_top) и применяется в okx.topUsdt.
// После смены выбора окно предлагает просканировать заново. Больше монет значит больше запросов: при 300 просмотр заметно дольше и тяжёлее для телефона, при 600 в два раза дольше ещё.
const KEY = 'ig_crypto_top', OPTS = TOP_SIZES;
const $ = (id) => document.getElementById(id);
const cur = () => { try { const v = +localStorage.getItem(KEY); return OPTS.includes(v) ? v : 100; } catch { return 100; } };

function inject() {
  const row = $('ogC');
  if (!row || $('ogTop')) return;
  const l = document.createElement('label');
  l.style.cssText = 'display:inline-flex;gap:6px;align-items:center;font-size:13px';
  l.innerHTML = `Монет в крипте: <select id="ogTop">${OPTS.map((n) => `<option value="${n}"${n === cur() ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
  l.title = 'Сколько самых оборотистых монет брать в просмотр (не сумма сделки). При 300 нужно около 900 запросов свечей, при 600 около 1800: это долго.';
  row.appendChild(l);
  $('ogTop').onchange = (e) => {
    try { localStorage.setItem(KEY, e.target.value); } catch { /* нет места */ }
    window.dispatchEvent(new CustomEvent('ig-profiles', { detail: { cls: 'crypto' } }));
  };
}

if (typeof document !== 'undefined') new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
