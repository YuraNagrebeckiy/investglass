// Настройки анализа: класс актива × горизонт → индикаторы с галочками, их параметры, таймфреймы, стоп и тейк.
// Нажатие на название индикатора открывает инструкцию и параметры. Значения проверяются в engine/profile.js, сохраняются в браузере (ig_profiles).
// Панель можно вставить в любой блок страницы: mountProfilePanel(host).
import { CLASSES, HORIZON_KEYS, SPEC, defaultProfile, profileFor, resolveProfile, diffOverride, normalizeAll, loadOverrides, saveOverride, setEnabled, isEnabled, STORE_KEY } from './engine/profile.js';
import { HZ, netRR } from './engine/scan.js';
import { TOPICS } from './learndata.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fx = (x) => (Number.isFinite(x) ? String(Math.round(x * 100) / 100).replace('.', ',') : '—');
const get = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);

export const TF_ALL = [['5m', '5 мин'], ['10m', '10 мин'], ['15m', '15 мин'], ['30m', '30 мин'], ['1h', '1 час'], ['4h', '4 часа'], ['1d', '1 день'], ['1w', '1 неделя'], ['1M', '1 месяц']];
const TF_ORDER = TF_ALL.map(([t]) => t);
const HZ_NAME = { short: 'Краткосрочный', mid: 'Среднесрочный', long: 'Долгосрочный' };
const RANGE = (path) => {
  const p = path.split('.');
  if (p[0] === 'ind') return SPEC[p[1]] && SPEC[p[1]][p[2]];
  if (p[1] === 'struct') return SPEC.struct[p[2]];
  return SPEC.hz[p[1]];
};

// Индикаторы на экране: ключ профиля, название, темы справочника, поля.
export const IND = [
  { k: 'ema', title: 'EMA (тренд)', topics: ['ema'], toggle: true, fields: [['p1', 'Быстрая, свечей'], ['p2', 'Средняя, свечей'], ['p3', 'Медленная, свечей']] },
  { k: 'macd', title: 'MACD (импульс)', topics: ['macd'], toggle: true, fields: [['fast', 'Быстрая EMA'], ['slow', 'Медленная EMA'], ['sig', 'Сигнальная линия']] },
  { k: 'rsi', title: 'RSI (перегрев)', topics: ['rsi'], toggle: true, fields: [['period', 'Период'], ['over', 'Порог перегрева']], mode: true },
  { k: 'atr', title: 'ATR (размах цены)', topics: ['atr'], toggle: false, fields: [['period', 'Период']] },
  { k: 'volume', title: 'Объём', topics: ['volume'], toggle: true, fields: [['min', 'Минимум к среднему']] },
  { k: 'structure', title: 'Структура рынка (свинги, BOS, CHoCH, order block, FVG)', topics: ['swing', 'bos', 'ob', 'fvg'], tri: true, struct: [['len', 'Длина свинга, свечей'], ['impulseK', 'Мин. импульс до пробоя, ATR'], ['fvgK', 'Мин. разрыв FVG, ATR'], ['blockK', 'Расстояние до противоположной зоны, ATR']] },
];

// Применить одно изменение к профилю. Если значение не прошло проверку (границы, порядок EMA, дробное там, где нужно целое), профиль остаётся прежним.
export function applyChange(cur, path, raw) {
  const cand = JSON.parse(JSON.stringify(cur)), parts = path.split('.');
  let o = cand; for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
  let val;
  if (typeof raw === 'boolean') val = raw;
  else if (path === 'ind.structure.on') val = raw === 'null' ? null : raw === 'true';
  else if (path === 'ind.rsi.mode') val = raw;
  else val = raw === '' || raw == null ? NaN : Number(raw);
  o[parts[parts.length - 1]] = val;
  const res = resolveProfile(cur.cls, cur.hz, cand), got = get(res, path);
  const ok = Object.is(got, val);
  if (ok) return { profile: res, ok: true };
  const r = RANGE(path), keep = resolveProfile(cur.cls, cur.hz, cur);
  const why = r ? `Значение не принято: допустимо от ${r[0]} до ${r[1]}${/\.(p1|p2|p3|fast|slow|sig|period|minTfs|len)$/.test(path) ? ', целое число' : ''}.` : 'Значение не принято.';
  const order = /ema\.p\d$/.test(path) ? ' Быстрая EMA должна быть короче средней, а средняя короче медленной: меняйте в таком порядке, чтобы условие всё время выполнялось.' : /macd\.(fast|slow)$/.test(path) ? ' Быстрая EMA должна быть короче медленной.' : '';
  return { profile: keep, ok: false, msg: why + order };
}

// Заменить набор таймфреймов (строки таблицы: включён ли таймфрейм и его вес).
export function applyTfs(cur, rows) {
  const tfs = rows.filter((r) => r.on).sort((a, b) => TF_ORDER.indexOf(a.tf) - TF_ORDER.indexOf(b.tf)).map((r) => [r.tf, Number(r.w)]);
  if (!tfs.length) return { profile: resolveProfile(cur.cls, cur.hz, cur), ok: false, msg: 'Нужен хотя бы один таймфрейм.' };
  if (tfs.some(([, w]) => !(w > 0 && w <= 10))) return { profile: resolveProfile(cur.cls, cur.hz, cur), ok: false, msg: 'Вес таймфрейма: число больше 0 и не больше 10.' };
  const cand = JSON.parse(JSON.stringify(cur)); cand.cfg.tfs = tfs;
  return { profile: resolveProfile(cur.cls, cur.hz, cand), ok: true };
}

// Схема стопа и тейка для условной цены 100 и ATR 2 %: сколько это от входа и какое получается отношение прибыли к риску после комиссий 0,1 % за сторону.
export function preview(p) {
  const entry = 100, atr = 2, stop = entry - p.cfg.stopK * atr, tp = entry + p.cfg.tpK * atr, rr = netRR(entry, atr, p.cfg.stopK, p.cfg.tpK, 0.001);
  const lo = Math.min(stop, entry) - 1, hi = Math.max(tp, entry) + 1, H = 150, y = (v) => Math.round(((hi - v) / (hi - lo)) * (H - 10) + 5);
  const line = (v, col, text) => `<line x1="0" x2="360" y1="${y(v)}" y2="${y(v)}" stroke="${col}" stroke-width="1.5" stroke-dasharray="${col === '#2563eb' ? '0' : '5 3'}"/><text x="6" y="${y(v) - 4}" fill="${col}" font-size="11">${esc(text)}</text>`;
  const svg = `<svg viewBox="0 0 360 ${H}" width="100%" height="${H}" role="img" aria-label="Схема стопа и тейка"><rect x="0" y="${y(tp)}" width="360" height="${y(entry) - y(tp)}" fill="#16a34a" opacity=".15"/><rect x="0" y="${y(entry)}" width="360" height="${y(stop) - y(entry)}" fill="#dc2626" opacity=".15"/>${line(tp, '#16a34a', `Тейк ${fx(tp)} (+${p.cfg.tpK}×ATR)`)}${line(entry, '#2563eb', 'Вход 100')}${line(stop, '#dc2626', `Стоп ${fx(stop)} (−${p.cfg.stopK}×ATR)`)}</svg>`;
  return { svg, rr, stop, tp, pass: rr >= p.cfg.minRR };
}

const topicBody = (k) => {
  const t = TOPICS[k]; if (!t) return '';
  return `<div class="pp-topic"><p><b>${esc(t.title)}</b>: ${esc(t.short)}</p><p><b>Что это.</b> ${esc(t.what)}</p><p><b>Как читать.</b> ${esc(t.read)}</p><p><b>Как пользоваться.</b> ${esc(t.use)}</p><p><b>Ловушки.</b> ${esc(t.trap)}</p><p class="hint">${esc(t.cfg)}</p></div>`;
};

function numField(p, d, path, label) {
  const r = RANGE(path), v = get(p, path), dv = get(d, path);
  return `<label>${esc(label)}<input type="number" step="any" inputmode="decimal" data-k="${path}" value="${esc(v)}"><small class="hint">по умолчанию ${esc(dv)}, допустимо ${r[0]}–${r[1]}</small></label>`;
}

export function panelHtml(S, all, open = new Set()) {
  const { cls, hz } = S, p = profileFor(all, cls, hz), d = defaultProfile(cls, hz), custom = !!(all[cls] && all[cls][hz]);
  const clsBtns = Object.entries(CLASSES).map(([c, name]) => `<button data-c="${c}" class="${c === cls ? 'on' : ''}" title="${isEnabled(all, c) ? 'участвует в анализе' : 'выключен'}">${isEnabled(all, c) ? '✓ ' : '○ '}${esc(name)}${all[c] && Object.keys(all[c]).length ? ' ✎' : ''}</button>`).join('');
  const hzBtns = HORIZON_KEYS.map((h) => `<button data-h="${h}" class="${h === hz ? 'on' : ''}">${esc(HZ_NAME[h])}${all[cls] && all[cls][h] ? ' ✎' : ''}</button>`).join('');
  const ind = IND.map((it) => {
    const on = it.toggle ? p.ind[it.k].on : true;
    const head = it.tri ? `<span>${esc(it.title)}</span>` : `${it.toggle ? `<input type="checkbox" data-k="ind.${it.k}.on"${on ? ' checked' : ''} aria-label="Включить">` : ''}<span>${esc(it.title)}</span>`;
    const state = it.tri ? ({ null: 'как в сканере', true: 'включена', false: 'выключена' })[String(p.ind.structure.on)] : (it.toggle ? (on ? 'включён' : 'выключен') : 'всегда считается');
    let body = '';
    if (it.fields) body += `<div class="three">${it.fields.map(([f, l]) => numField(p, d, `ind.${it.k}.${f}`, l)).join('')}</div>`;
    if (it.mode) body += `<label>Подход<select data-k="ind.rsi.mode"><option value="trend"${p.ind.rsi.mode === 'trend' ? ' selected' : ''}>По тренду</option><option value="reversion"${p.ind.rsi.mode === 'reversion' ? ' selected' : ''}>От перекупленности / перепроданности</option></select></label>`;
    if (it.tri) body += `<label>Правило структуры<select data-k="ind.structure.on"><option value="null"${p.ind.structure.on === null ? ' selected' : ''}>Как задано в сканере (галочка «Общего анализа»)</option><option value="true"${p.ind.structure.on === true ? ' selected' : ''}>Всегда включена</option><option value="false"${p.ind.structure.on === false ? ' selected' : ''}>Выключена</option></select></label><div class="two">${it.struct.map(([f, l]) => numField(p, d, `cfg.struct.${f}`, l)).join('')}</div>`;
    return `<details data-ind="${it.k}"${open.has(it.k) ? ' open' : ''}><summary>${head} <small class="hint">${esc(state)}</small></summary>${body}${it.topics.map(topicBody).join('')}</details>`;
  }).join('');
  const tfRows = TF_ALL.map(([t, l]) => { const row = p.cfg.tfs.find(([x]) => x === t); return `<tr><td><label class="chk"><input type="checkbox" data-tf="${t}"${row ? ' checked' : ''}> ${esc(l)}</label></td><td><input type="number" step="any" data-tfw="${t}" value="${row ? row[1] : ''}" style="max-width:80px"${row ? '' : ' disabled'}></td></tr>`; }).join('');
  const pv = preview(p);
  const risk = `<details data-ind="risk"${open.has('risk') ? ' open' : ''}><summary><span>Риск-менеджмент и таймфреймы</span> <small class="hint">стоп ${p.cfg.stopK}×ATR, тейк ${p.cfg.tpK}×ATR, отношение не ниже ${p.cfg.minRR}</small></summary>
  <div class="three">${numField(p, d, 'cfg.stopK', 'Стоп, ×ATR')}${numField(p, d, 'cfg.tpK', 'Тейк, ×ATR')}${numField(p, d, 'cfg.minRR', 'Мин. прибыль к риску')}</div>
  <div class="two">${numField(p, d, 'cfg.minTfs', 'Минимум согласных таймфреймов')}</div>
  <h3>Таймфреймы и веса</h3><table class="mini-t"><tr><th>Таймфрейм</th><th>Вес</th></tr>${tfRows}</table><p class="hint">Старший таймфрейм обычно весит больше. Данные нужны по каждому включённому таймфрейму.</p>
  <h3>Как это выглядит на цене</h3>${pv.svg}<p class="hint">Условный пример для Long: цена 100, ATR 2 % от цены, комиссия 0,1 % за сторону. Прибыль к риску после комиссий ${fx(pv.rr)}${pv.pass ? ': сигнал пройдёт проверку.' : `: ниже порога ${p.cfg.minRR}, такой сигнал будет отсечён.`} Для Short всё зеркально.</p>
  ${topicBody('rr')}${topicBody('hz')}</details>`;
  return `<div class="pp"><p class="hint">Для каждого класса актива свои настройки. Значок ✎ означает, что класс или горизонт настроен вами; ✓ — класс участвует в анализе. Пока вы ничего не меняли, действуют стандартные значения.</p>
  <div class="seg" id="ppCls">${clsBtns}</div>
  <label class="chk"><input type="checkbox" data-en="1"${isEnabled(all, cls) ? ' checked' : ''}> Класс «${esc(CLASSES[cls])}» участвует в анализе</label>
  <div class="seg" id="ppHz">${hzBtns}</div>
  <p class="hint">${esc(HZ[hz].note)}.${custom ? ' Для этого горизонта есть ваши настройки.' : ' Стандартные значения.'}</p>
  ${ind}${risk}
  <div class="row"><button class="btn sm ghost" data-act="reset">Вернуть стандартные (${esc(CLASSES[cls])}, ${esc(HZ_NAME[hz].toLowerCase())})</button><button class="btn sm ghost" data-act="export">Скачать настройки</button><label class="btn sm ghost" style="cursor:pointer">Загрузить настройки<input type="file" accept="application/json,.json" data-act="import" hidden></label></div>
  <p class="hint" data-msg></p></div>`;
}

export function mountProfilePanel(host, { storage = localStorage } = {}) {
  const S = { cls: 'crypto', hz: 'mid' }, open = new Set();
  let msg = '';
  const all = () => loadOverrides(storage);
  const render = () => { host.innerHTML = panelHtml(S, all(), open); const m = host.querySelector('[data-msg]'); if (m) m.textContent = msg; };
  const persist = (profile) => {
    saveOverride(storage, S.cls, S.hz, diffOverride(S.cls, S.hz, profile));
    window.dispatchEvent(new CustomEvent('ig-profiles', { detail: { cls: S.cls, hz: S.hz } }));
  };
  const cur = () => profileFor(all(), S.cls, S.hz);
  host.addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]'), h = e.target.closest('[data-h]'), a = e.target.closest('[data-act]');
    if (c) { S.cls = c.dataset.c; msg = ''; render(); return; }
    if (h) { S.hz = h.dataset.h; msg = ''; render(); return; }
    if (a && a.dataset.act === 'reset') {
      if (!confirm('Вернуть стандартные настройки для этого класса и горизонта?')) return;
      saveOverride(storage, S.cls, S.hz, null); window.dispatchEvent(new CustomEvent('ig-profiles', { detail: { cls: S.cls, hz: S.hz } })); msg = 'Стандартные значения восстановлены.'; render(); return;
    }
    if (a && a.dataset.act === 'export') {
      const blob = new Blob([JSON.stringify({ app: 'InvestGlass', kind: 'profiles', saved: new Date().toISOString(), profiles: all() }, null, 2)], { type: 'application/json' });
      const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = 'investglass-profiles.json'; l.click(); msg = 'Файл настроек скачан.'; render();
    }
  });
  host.addEventListener('toggle', (e) => { const k = e.target && e.target.dataset && e.target.dataset.ind; if (!k) return; if (e.target.open) open.add(k); else open.delete(k); }, true);
  host.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.en) { setEnabled(storage, S.cls, t.checked); window.dispatchEvent(new CustomEvent('ig-profiles', { detail: { cls: S.cls } })); msg = ''; render(); return; }
    if (t.dataset.act === 'import') {
      const f = t.files && t.files[0]; if (!f) return;
      f.text().then((txt) => {
        let obj; try { obj = JSON.parse(txt); } catch { msg = 'Файл не прочитан: это не JSON.'; render(); return; }
        const clean = normalizeAll(obj && obj.profiles ? obj.profiles : obj);
        if (!confirm('Заменить все ваши настройки анализа настройками из файла?')) return;
        storage.setItem(STORE_KEY, JSON.stringify(clean)); window.dispatchEvent(new CustomEvent('ig-profiles', { detail: {} })); msg = 'Настройки загружены.'; render();
      });
      return;
    }
    let res;
    if (t.dataset.tf || t.dataset.tfw) {
      const rows = TF_ALL.map(([tf]) => { const on = host.querySelector(`[data-tf="${tf}"]`).checked, w = host.querySelector(`[data-tfw="${tf}"]`).value; return { tf, on, w: w === '' ? 1 : w }; });
      res = applyTfs(cur(), rows);
    } else if (t.dataset.k) res = applyChange(cur(), t.dataset.k, t.type === 'checkbox' ? t.checked : t.value);
    else return;
    if (res.ok) persist(res.profile);
    msg = res.ok ? 'Сохранено в браузере.' : res.msg;
    // Перерисовка откладывается: поле, в котором шёл ввод, ещё теряет фокус, и удалять его прямо в этот момент браузер не даёт.
    setTimeout(render, 0);
  });
  render();
  return { render, state: S };
}

if (typeof document !== 'undefined') {
  let tries = 0;
  const mount = () => {
    const sec = document.getElementById('scan');
    if (!sec) { if (tries++ < 100) setTimeout(mount, 200); return; }
    if (document.getElementById('profPanel')) return;
    const card = document.createElement('div'); card.id = 'profPanel'; card.className = 'card glass';
    card.innerHTML = '<details><summary><h2 style="display:inline">Настройки анализа</h2> <small class="hint">классы активов, горизонты, индикаторы, стоп и тейк</small></summary><div id="profPanelBody"></div></details>';
    sec.appendChild(card);
    mountProfilePanel(card.querySelector('#profPanelBody'));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
}
