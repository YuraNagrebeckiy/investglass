// Слои графика идеи: что можно включать и выключать галочками (вход, стоп, тейк, уровни, EMA, свинги, BOS и CHoCH, order block, fair value gap),
// их цвета и описание вида для справки, расчёт структурных слоёв по свечам и сохранение выбора. Чистые функции без обращения к странице.
// Структура считается теми же функциями, что и правило отбора (engine/structure.js), с настройками по умолчанию: свинг подтверждается пятью свечами.
import { structure, orderBlocks, fairValueGaps, DEFAULTS } from './structure.js';
import { atr as atrFn } from './indicators.js';

export const COLORS = { grey: '#8b949e', up: '#2ea043', dn: '#f85149', choch: '#a371f7', ob: '#1fb6c9', fvg: '#d29922' };

export const LAYER_DEFS = [
  { id: 'entry', name: 'Вход', def: true, color: COLORS.grey, look: 'Серая пунктирная линия на уровне входа и серый треугольник со словом «Вход» у последней свечи.', what: 'Цена, по которой идея предполагает вход.' },
  { id: 'stop', name: 'Стоп', def: true, color: COLORS.dn, look: 'Красная пунктирная линия и красная полупрозрачная зона между входом и стопом справа от свечей.', what: 'Уровень, где идея считается проваленной. Размер красной зоны это ваш риск.' },
  { id: 'tp', name: 'Тейк', def: true, color: COLORS.up, look: 'Зелёная пунктирная линия, зелёная зона между входом и целью и стрелка сценария справа от свечей.', what: 'Цена, где фиксируется прибыль. Стрелка это сценарий идеи, а не прогноз.' },
  { id: 'sr', name: 'Уровни П и С', def: true, color: '#3fb950', look: 'Тонкие точечные линии: зелёные П1–П3 (поддержка) и красные С1–С3 (сопротивление).', what: 'Цены, от которых график раньше разворачивался: найдены по локальным экстремумам.' },
  { id: 'ema', name: 'EMA 12 и 26', def: true, color: '#4c8dff', look: 'Синяя линия EMA 12 (быстрая) и оранжевая EMA 26 (медленная), идут по свечам.', what: 'Скользящие средние: быстрая выше медленной говорит о росте, ниже о снижении.' },
  { id: 'swings', name: 'Свинги', def: false, color: COLORS.grey, look: 'Маленькие серые треугольники: остриём вниз над локальным максимумом (свинг-максимум), остриём вверх под локальным минимумом (свинг-минимум).', what: 'Точки разворота, подтверждённые пятью свечами с каждой стороны. От них считаются пробои структуры и стоп.' },
  { id: 'bos', name: 'BOS и CHoCH', def: false, color: COLORS.choch, look: 'Штриховая линия от свинга до свечи, закрывшейся за ним, и подпись. BOS зелёный при пробое вверх и красный при пробое вниз. CHoCH фиолетовый.', what: 'BOS (break of structure) продолжение тренда: закрытие за свингом по ходу тренда. CHoCH (change of character) первый пробой против тренда, ранний признак смены направления.' },
  { id: 'ob', name: 'Order block', def: false, color: COLORS.ob, look: 'Бирюзовая полупрозрачная зона от свечи-блока вправо с подписью «OB ▲» (бычий) или «OB ▼» (медвежий). Сплошная рамка: цена ещё не заходила. Пунктирная: цену уже проверяли в зоне.', what: 'Последняя свеча перед сильным пробоем: зона, где крупные участники могли набирать позицию. Цена часто возвращается к ней. Закрытие за дальней границей отменяет зону, такие не показываются.' },
  { id: 'fvg', name: 'FVG', def: false, color: COLORS.fvg, look: 'Янтарная полупрозрачная зона от трёх свечей вправо с подписью «FVG ▲» или «FVG ▼». Пунктирная рамка: зона закрыта частично.', what: 'Fair value gap: разрыв между тенью первой и третьей свечи при резком движении, где цена почти не торговалась. Рынок часто возвращается его закрыть. Полностью закрытые разрывы не показываются.' },
];

const KEY = 'ig_chart_layers';
const store = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
export const defaultLayers = () => Object.fromEntries(LAYER_DEFS.map((d) => [d.id, d.def]));

export function getLayers(storage = store()) {
  const out = defaultLayers();
  try { const v = JSON.parse(storage && storage.getItem(KEY)); if (v && typeof v === 'object') for (const d of LAYER_DEFS) if (typeof v[d.id] === 'boolean') out[d.id] = v[d.id]; } catch { /* оставляем значения по умолчанию */ }
  return out;
}
export function saveLayers(layers, storage = store()) {
  try { if (storage) storage.setItem(KEY, JSON.stringify(Object.fromEntries(LAYER_DEFS.map((d) => [d.id, !!layers[d.id]])))); } catch { /* нет места */ }
}

// Структурные слои по свечам: свинги, пробои, действующие зоны order block и незакрытые fair value gap.
export function buildLayers(cs, opt = {}) {
  const o = { ...DEFAULTS, ...opt }, n = cs ? cs.length : 0, empty = { swings: [], events: [], obs: [], fvgs: [], trend: 0, n };
  if (n < 2 * o.len + 5) return empty;
  const A = atrFn(cs.map((x) => x.h), cs.map((x) => x.l), cs.map((x) => x.c), 14);
  const st = structure(cs, o.len);
  return {
    swings: st.swings, events: st.events, trend: st.trend, n,
    obs: orderBlocks(cs, st.events, A, o.impulseK).filter((z) => z.state !== 'broken'),
    fvgs: fairValueGaps(cs, A, o.fvgK).filter((z) => z.state !== 'filled'),
  };
}

// Кэш: график перерисовывается при каждом листании, а структура зависит только от свечей.
const cache = new Map();
export function layersFor(cs, opt) {
  const k = cs.length + '|' + (cs[0] && cs[0].t) + '|' + (cs[cs.length - 1] && cs[cs.length - 1].t) + '|' + (cs[cs.length - 1] && cs[cs.length - 1].c) + '|' + JSON.stringify(opt || null);
  if (!cache.has(k)) { if (cache.size > 24) cache.delete(cache.keys().next().value); cache.set(k, buildLayers(cs, opt)); }
  return cache.get(k);
}
