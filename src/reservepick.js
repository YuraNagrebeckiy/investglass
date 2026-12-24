// Выбор запаса денег (5, 7 или 10 %) в окне автоторговли: подпись, пояснение и пересчёт в деньги под полем «Выделить» по каждому счёту.
// Выбор сохраняется сразу (autocfg.js, ключ ig_autotrade_reserve) и применяется со следующего прохода автоторговли; открытые позиции не меняются. Autopanel.js больше не трогается: блок вставляется перед строкой кабинета (apCab_*) и восстанавливается после каждой перерисовки панели.
import { loadCfg, getReserve, setReserve, RESERVE_OPTIONS, RESERVE_DEFAULT, RESERVE_HELP, TITLE, CURRENCY } from './engine/autocfg.js';

const CLS = ['crypto', 'moex'];
const $ = (id) => document.getElementById(id);
const nf = (x, d = 0) => (Number.isFinite(x) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: d }).format(x) : '—');
const TIP = { crypto: 'Для крипты рекомендуем 10 %, особенно с плечом: фандинг и проскальзывание здесь заметнее. Без плеча хватит и 7 %.', moex: 'Для Мосбиржи без плеча рекомендуем 5 %: комиссия брокера мала, остаток от округления до лота больше всего. Если лоты дорогие, берите 7 %.' };

function budgetOf(c) {
  const e = $('apBud_' + c), v = e ? parseFloat(String(e.value).replace(',', '.')) : NaN;
  return Number.isFinite(v) && v > 0 ? v : 0;
}
function info(c) {
  const el = $('apResInfo_' + c);
  if (!el) return;
  const pct = getReserve(c, loadCfg(localStorage)), bud = budgetOf(c), cur = CURRENCY[c];
  el.innerHTML = (bud > 0 ? `Из ${nf(bud)} ${cur} в сделки пойдёт ${nf(bud * (1 - pct / 100))}, в запасе останется ${nf((bud * pct) / 100)}. ` : 'Укажите выделенную сумму: здесь появится пересчёт в деньги. ') + `${TIP[c]} Изменение применяется со следующего прохода, открытые позиции не меняет.`;
}
function draw(c) {
  const box = $('apRes_' + c);
  if (!box) return;
  const cur = getReserve(c, loadCfg(localStorage));
  box.innerHTML = `<label style="display:flex;flex-direction:column;font-size:12px;gap:2px;width:210px">Запас денег, % от выделенных (${esc(TITLE[c])})<select id="apResSel_${c}">${RESERVE_OPTIONS.map((p) => `<option value="${p}"${p === cur ? ' selected' : ''}>${p} %${p === RESERVE_DEFAULT[c] ? ' (рекомендуется)' : ''}</option>`).join('')}</select></label><div class="hint" id="apResInfo_${c}" style="margin-top:3px"></div><details style="margin-top:2px"><summary class="hint" style="cursor:pointer">Зачем нужен запас</summary><p class="hint">${esc(RESERVE_HELP)}</p></details>`;
  $('apResSel_' + c).onchange = (e) => { e.stopPropagation(); setReserve(c, +e.target.value); info(c); };
  info(c);
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

function mount() {
  for (const c of CLS) {
    const host = $('apCab_' + c);
    if (!host || $('apRes_' + c)) continue;
    const box = document.createElement('div');
    box.id = 'apRes_' + c; box.style.margin = '6px 0';
    host.insertAdjacentElement('beforebegin', box);
    draw(c);
  }
}

if (typeof document !== 'undefined') {
  new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('input', (e) => { const m = e.target && /^apBud_(crypto|moex)$/.exec(e.target.id || ''); if (m) info(m[1]); });
  document.addEventListener('change', (e) => { const m = e.target && /^apBud_(crypto|moex)$/.exec(e.target.id || ''); if (m) setTimeout(() => info(m[1]), 0); });
  mount();
}
