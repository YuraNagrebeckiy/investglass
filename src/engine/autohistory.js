// История автоторговли: что менялось в настройках, перерывы страницы и архив прошлого запуска. Чистые функции без страницы и сети, поэтому проверяются тестами.
// События пишутся в журнал решений хранилища (тип cfg и run:*), поэтому остаются после перезагрузки и попадают в «Весь журнал» и в выгрузку.
const T = { crypto: 'Крипта', moex: 'Мосбиржа' };
const A = { on: 'счёт включён', budget: 'выделено', min: 'вход от', max: 'вход до', risk: 'риск на сделку, %', maxOpen: 'макс. позиций', brokerId: 'брокер', lev: 'плечо' };
const G = { allowLong: 'Long', allowShort: 'Short', strongOnly: 'только сильные', minStrength: 'мин. сила' };
const show = (v) => (typeof v === 'boolean' ? (v ? 'да' : 'нет') : v === '' || v == null ? '—' : String(v));

// Что изменилось между двумя наборами настроек. cls: рынок, к которому относится изменение, или null для общих настроек.
export function diffCfg(a, b) {
  const out = [];
  for (const c of ['crypto', 'moex']) for (const k of Object.keys(A)) {
    const x = a && a[c] ? a[c][k] : undefined, y = b && b[c] ? b[c][k] : undefined;
    if (x !== y) out.push({ cls: c, text: `${T[c]}: ${A[k]} ${show(x)} → ${show(y)}` });
  }
  for (const k of Object.keys(G)) if ((a && a[k]) !== (b && b[k])) out.push({ cls: null, text: `${G[k]} ${show(a && a[k])} → ${show(b && b[k])}` });
  return out;
}

export function gapText(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'менее минуты';
  if (m < 60) return m + ' мин';
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return h + ' ч' + (r ? ' ' + r + ' мин' : '');
  const d = Math.floor(h / 24), hh = h % 24;
  return d + ' дн' + (hh ? ' ' + hh + ' ч' : '');
}

// Закрытые позиции прошлого запуска помечаются архивными: остаются в хранилище (повторный вход по тому же сигналу невозможен), но не входят в итоги нового счёта.
export const archivePositions = (positions) => (positions || []).filter((p) => p.status === 'closed' && !p.archived).map((p) => ({ ...p, archived: true }));
export const accSummary = (a, cur = '') => (a ? `выделено ${r(a.budget)} ${cur}, свободно ${r(a.cash)}, результат ${r(a.realized)}, комиссии ${r(a.fees)}`.replace(/\s+,/g, ',') : 'счёта не было');
const r = (x) => (Number.isFinite(x) ? String(Math.round(x * 100) / 100).replace('.', ',') : '—');
