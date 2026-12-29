// Офлайн-таблица связей активов (config/linkgraph.json) и всё, что из неё строится: соседи актива, драйверы отрасли, план поиска новостей и текст для модели.
// Чистые функции без сети и браузера. Таблица работает без интернета: модель получает из неё список связанных активов и драйверов с весами и знаками и по нему решает, что искать и как оценивать заголовок.
// Прежняя таблица config/links.json (отрасль, факторы, список связей) читается как запасная: недостающие связи берутся оттуда с весом 1.
import { titleHas } from './newsmatch.js';

export const REL_RU = { peer: 'аналог или конкурент', same_issuer: 'тот же эмитент', parent: 'материнская компания', sub: 'дочерняя компания', supplier: 'поставщик', customer: 'покупатель', leader: 'лидер рынка', follower: 'зависит от лидера' };
const INV = { peer: 'peer', same_issuer: 'same_issuer', parent: 'sub', sub: 'parent', supplier: 'customer', customer: 'supplier', leader: 'follower', follower: 'leader' };
const PRIO = { same_issuer: 0, parent: 1, sub: 1, supplier: 2, customer: 2, leader: 3, follower: 3, peer: 4 };
const RELS = Object.keys(INV);
const upper = (s) => String(s || '').replace(/-USDT$/i, '').toUpperCase();

function add(map, a, b, rel, w, why) {
  if (!a || !b || a === b) return;
  const list = map.get(a) || [];
  const old = list.find((x) => x.id === b);
  if (old) { if (w > old.w) Object.assign(old, { rel, w, why }); } else list.push({ id: b, rel, w, why: why || '' });
  map.set(a, list);
}
// rel описывает роль a по отношению к b (a родитель b, a поставщик b, a лидер b): в списке a сосед b получает обратную роль, в списке b сосед a получает саму роль.
function link(map, a, b, rel, w, why) { add(map, a, b, INV[rel], w, why); add(map, b, a, rel, w, why); }

// Индекс из таблицы: соседи, драйверы, переопределения по активам. legacy: содержимое config/links.json (необязательно).
export function build(graph, legacy = null) {
  const g = graph || {}, nei = new Map(), crypto = g.crypto || {};
  for (const gr of g.groups || []) {
    const m = (gr.m || []).map(upper);
    if (gr.pairs) for (const [a, b] of gr.pairs) link(nei, upper(a), upper(b), gr.rel, gr.w, gr.why);
    for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) link(nei, m[i], m[j], gr.rel, gr.w, gr.why);
  }
  for (const e of g.edges || []) link(nei, upper(e.a), upper(e.b), e.rel, e.w, e.why);
  if (crypto.leader) {
    const L = upper(crypto.leader);
    for (const [k, w] of Object.entries(crypto.followers || {})) link(nei, L, upper(k), 'leader', w, 'движение биткоина задаёт настроение по альткоинам');
    for (const gr of crypto.groups || []) { const m = (gr.m || []).map(upper); for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) link(nei, m[i], m[j], 'peer', gr.w, gr.why); }
  }
  const items = (legacy && legacy.items) || {}, skip = new Set((g.ignoreLegacy || []).flatMap(([a, b]) => [upper(a) + '>' + upper(b), upper(b) + '>' + upper(a)]));
  for (const [id, it] of Object.entries(items)) for (const l of it.links || []) if (!skip.has(upper(id) + '>' + upper(l)) && !(nei.get(upper(id)) || []).some((x) => x.id === upper(l))) link(nei, upper(id), upper(l), 'peer', 1, 'связь из прежней таблицы');
  return { graph: g, nei, legacy: legacy || {}, items };
}

export function neighbors(idx, id, { max = 6, minW = 1 } = {}) {
  const list = (idx.nei.get(upper(id)) || []).filter((x) => x.w >= minW);
  return list.sort((a, b) => b.w - a.w || PRIO[a.rel] - PRIO[b.rel] || (a.id < b.id ? -1 : 1)).slice(0, max);
}

// Драйверы: отрасль (по прежней таблице) плюс переопределения по активу и для крипты; одинаковые сливаются по максимальной важности.
export function driversFor(idx, asset) {
  const g = idx.graph, id = upper(asset.id), out = new Map();
  const put = (d, sign, w) => { const def = (g.drivers || {})[d]; if (!def) return; const old = out.get(d); if (!old || w > old.w) out.set(d, { id: d, name: def.name, kw: def.kw, sign, w }); };
  if (asset.market === 'crypto') for (const [d, s, w] of (g.crypto && g.crypto.drivers) || []) put(d, s, w);
  else {
    const sector = asset.sector || (idx.items[asset.id] && idx.items[asset.id].sector) || '';
    for (const [d, s, w] of (g.sectorDrivers || {})[sector] || []) put(d, s, w);
  }
  for (const [d, s, w] of ((g.assets || {})[id] || {}).drivers || []) put(d, s, w);
  return [...out.values()].sort((a, b) => b.w - a.w);
}

// План поиска по активу: что искать про сам актив, про его важные связи и про драйверы. aliasOf(id) даёт названия для поиска в заголовках (например aliasesFor из newsmatch.js).
export function plan(idx, asset, { aliasOf = () => [], maxLinked = 5 } = {}) {
  const id = upper(asset.id), sector = asset.sector || (idx.items[asset.id] && idx.items[asset.id].sector) || '';
  const linked = neighbors(idx, id, { max: maxLinked }).map((n) => ({ ...n, aliases: aliasOf(n.id) || [] }));
  return { id, name: asset.name || id, market: asset.market || 'stock', sector, linked, drivers: driversFor(idx, { ...asset, sector }) };
}

// Какие связи затрагивает заголовок: по названиям связанных активов и по словам драйверов. Возвращает метки для показа и для подсказки модели.
// К заголовку добавляется пробел в конце, чтобы слова драйверов с пробелом на конце («золото ») работали и в конце заголовка и не цеплялись за «золотой».
export function tagHeadline(p, title0) {
  const tags = [], title = String(title0 || '') + ' ';
  for (const l of p.linked) if (l.aliases.some((a) => titleHas(title, a))) tags.push({ type: 'linked', id: l.id, rel: l.rel, w: l.w });
  for (const d of p.drivers) if (d.kw.some((k) => titleHas(title, k))) tags.push({ type: 'driver', id: d.id, sign: d.sign, w: d.w });
  return tags;
}
// Слова для общего поиска по ленте: что нужно искать, кроме самого актива.
export function searchTerms(p) {
  const out = [];
  for (const l of p.linked) for (const a of l.aliases) out.push({ type: 'linked', id: l.id, term: a });
  for (const d of p.drivers) for (const k of d.kw) out.push({ type: 'driver', id: d.id, term: k });
  return out;
}

const sgnText = (s) => (s > 0 ? 'рост драйвера хорош для актива' : s < 0 ? 'рост драйвера плох для актива' : 'направление определяй по тексту заголовка');
// Строка таблицы для одного актива: то, что модель должна «выучить» перед оценкой заголовков.
export function digestLine(p) {
  const l = p.linked.map((x) => `${x.id} (${REL_RU[x.rel] || x.rel}, важность ${x.w}${x.why ? ': ' + x.why : ''})`).join('; ') || 'нет';
  const d = p.drivers.map((x) => `${x.id} «${x.name}» (${sgnText(x.sign)}, важность ${x.w})`).join('; ') || 'нет';
  return `${p.id}${p.sector ? ' (' + p.sector + ')' : ''}. Связи: ${l}. Драйверы: ${d}.`;
}
export const RULES = 'Тебе дана таблица связей активов. Для каждого заголовка сначала найди, к чему он относится: сам актив (rel=asset), связанный актив из таблицы (rel=linked, ref=тикер), драйвер из таблицы (rel=driver, ref=код драйвера), отрасль (rel=sector) или рынок в целом (rel=macro). '
  + 'Оценка s всегда про влияние на ЦЕНУ ТОГО актива, который указан в k. Для драйвера учитывай знак из таблицы: если драйвер растёт, а знак плюс, оценка положительная; знак минус переворачивает её; знак 0 значит смотри на текст. '
  + 'Для связанных активов: аналог или конкурент переносит отраслевой эффект частично (обычно не больше 1 по модулю), а проблемы одного конкурента без отраслевой причины оставляй нейтральными; материнская и дочерняя компании переносят событие сильнее (до 2); поставщик и покупатель влияют через цену и объём поставок; тот же эмитент означает одну и ту же новость. '
  + 'Важность связи от 1 до 3: чем она ниже, тем осторожнее оценка. Если заголовок не связан ни с чем из таблицы, rel=macro и s близко к нулю. Не выдумывай связей, которых нет в таблице.';
// Блок для сообщения модели по пачке активов: правила и строки таблицы только для этих активов (экономит запрос).
export function promptBlock(plans) { return RULES + '\nТаблица связей:\n' + plans.map(digestLine).join('\n'); }

// Проверка таблицы: ссылки на несуществующие драйверы, неизвестные связи, повторы и самоссылки. known: необязательный набор известных тикеров.
export function validate(graph, known = null) {
  const bad = [], g = graph || {}, drivers = g.drivers || {}, seen = new Set();
  const chkD = (where, list) => { for (const [d, s, w] of list || []) { if (!drivers[d]) bad.push(`${where}: нет драйвера ${d}`); if (![-1, 0, 1].includes(s)) bad.push(`${where}: знак ${s}`); if (![1, 2, 3].includes(w)) bad.push(`${where}: важность ${w}`); } };
  for (const [s, list] of Object.entries(g.sectorDrivers || {})) chkD('отрасль ' + s, list);
  for (const [a, v] of Object.entries(g.assets || {})) chkD('актив ' + a, v.drivers);
  chkD('крипта', g.crypto && g.crypto.drivers);
  for (const gr of g.groups || []) {
    if (!RELS.includes(gr.rel)) bad.push(`группа ${gr.id}: связь ${gr.rel}`);
    if (![1, 2, 3].includes(gr.w)) bad.push(`группа ${gr.id}: важность ${gr.w}`);
    const m = [...(gr.m || []), ...(gr.pairs || []).flat()];
    if (new Set(m).size !== m.length && !gr.pairs) bad.push(`группа ${gr.id}: повтор тикера`);
    if (known) for (const t of m) if (!known.has(t)) bad.push(`группа ${gr.id}: неизвестный тикер ${t}`);
  }
  for (const e of g.edges || []) {
    const k = e.a + '>' + e.b;
    if (e.a === e.b) bad.push('связь с самим собой ' + e.a);
    if (seen.has(k)) bad.push('повтор связи ' + k); seen.add(k);
    if (!RELS.includes(e.rel)) bad.push(`связь ${k}: ${e.rel}`);
    if (![1, 2, 3].includes(e.w)) bad.push(`связь ${k}: важность ${e.w}`);
    if (known) for (const t of [e.a, e.b]) if (!known.has(t)) bad.push(`связь ${k}: неизвестный тикер ${t}`);
  }
  return bad;
}
